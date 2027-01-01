import {
  getChatConversation,
  saveChatConversation,
  saveQuizMessage,
  updateChatConversation,
  clearChatConversation,
} from "@/actions/agentChat.actions";
import { getCurrentUser } from "@/utils/user.utils";
import { PrismaClient } from "@/generated/prisma/client";
import { APP_CONSTANTS } from "@/lib/constants";

const prisma = new PrismaClient({} as never);

vi.mock("@/generated/prisma/client", () => {
  const mPrismaClient = {
    chatConversation: {
      findUnique: vi.fn(),
      upsert: vi.fn(async () => ({ id: "conv-1" })),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  };
  return {
    PrismaClient: vi.fn(function () {
      return mPrismaClient;
    }),
  };
});

vi.mock("@/utils/user.utils", () => ({ getCurrentUser: vi.fn() }));

const mockUser = { id: "user-1" };
const msg = (id: string) => ({
  id,
  role: "user",
  parts: [{ type: "text", text: id }],
});

describe("agentChat actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getCurrentUser as any).mockResolvedValue(mockUser);
  });

  it("getChatConversation scopes the read by userId", async () => {
    (prisma.chatConversation.findUnique as any).mockResolvedValue({
      messages: JSON.stringify([msg("a")]),
    });
    const result = await getChatConversation();
    expect(prisma.chatConversation.findUnique).toHaveBeenCalledWith({
      where: { userId: "user-1" },
    });
    expect(result.data).toEqual([msg("a")]);
  });

  it("getChatConversation returns an empty transcript when there is no row", async () => {
    (prisma.chatConversation.findUnique as any).mockResolvedValue(null);
    const result = await getChatConversation();
    expect(result.success).toBe(true);
    expect(result.data).toEqual([]);
  });

  it("getChatConversation returns an empty transcript when the JSON is corrupt", async () => {
    (prisma.chatConversation.findUnique as any).mockResolvedValue({
      messages: "{ not json",
    });
    const result = await getChatConversation();
    expect(result.success).toBe(true);
    expect(result.data).toEqual([]);
  });

  it("saveChatConversation upserts on userId and never accepts one as an argument", async () => {
    await saveChatConversation([msg("a")] as any);
    const call = (prisma.chatConversation.upsert as any).mock.calls[0][0];
    expect(call.where).toEqual({ userId: "user-1" });
    expect(call.create.userId).toBe("user-1");
    expect(saveChatConversation.length).toBe(1);
  });

  it("saveChatConversation returns the conversation's id", async () => {
    (prisma.chatConversation.upsert as any).mockResolvedValueOnce({ id: "conv-1" });
    expect(await saveChatConversation([msg("a")] as any)).toEqual({ success: true, conversationId: "conv-1" });
    expect((prisma.chatConversation.upsert as any).mock.calls[0][0].select).toEqual({ id: true });
  });

  it("saveChatConversation trims to the newest AGENT_CHAT_MAX_STORED_MESSAGES", async () => {
    const many = Array.from(
      { length: APP_CONSTANTS.AGENT_CHAT_MAX_STORED_MESSAGES + 5 },
      (_, i) => msg(`m${i}`),
    );
    await saveChatConversation(many as any);
    const call = (prisma.chatConversation.upsert as any).mock.calls[0][0];
    const stored = JSON.parse(call.update.messages);
    expect(stored).toHaveLength(APP_CONSTANTS.AGENT_CHAT_MAX_STORED_MESSAGES);
    expect(stored[stored.length - 1].id).toBe(`m${many.length - 1}`);
  });

  it("updateChatConversation updates the caller's row and never creates one", async () => {
    await updateChatConversation([msg("a")] as any);
    expect(prisma.chatConversation.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      data: { messages: JSON.stringify([msg("a")]) },
    });
    expect(prisma.chatConversation.upsert).not.toHaveBeenCalled();
  });

  it("clearChatConversation deletes only the caller's row", async () => {
    await clearChatConversation();
    expect(prisma.chatConversation.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
    });
  });

  describe("quiz progress", () => {
    const quizMessage = (rev: number, id = "a1") => ({
      id, role: "assistant", parts: [
        { type: "data-quiz", id: "c1", data: { job: { id: "j1", title: "Engineer", company: "Acme" }, target: 10, questions: [] } },
        { type: "data-quiz-progress", id: "c1", data: { rev, phase: "question", answers: [], total: 10, missed: [], unticked: [] } },
      ],
    });
    const stored = (...messages: unknown[]) =>
      (prisma.chatConversation.findUnique as any).mockResolvedValue({ messages: JSON.stringify(messages) });
    const written = () => {
      const calls = (prisma.chatConversation.updateMany as any).mock.calls;
      expect(calls).toHaveLength(1);
      return JSON.parse(calls[0][0].data.messages);
    };
    const saveQuiz = (message: unknown, afterMessageId = "u1") => saveQuizMessage({ message, afterMessageId } as any);

    beforeEach(() => (prisma.chatConversation.findUnique as any).mockResolvedValue(null));

    it("saveQuizMessage replaces its own message in the caller's row and never creates one", async () => {
      stored(msg("u1"), quizMessage(1), msg("u2"));
      expect(await saveQuiz(quizMessage(2))).toEqual({ success: true });
      expect(written()).toEqual([msg("u1"), quizMessage(2), msg("u2")]);
      expect((prisma.chatConversation.findUnique as any).mock.calls[0][0].where).toEqual({ userId: "user-1" });
      expect((prisma.chatConversation.updateMany as any).mock.calls[0][0].where).toEqual({ userId: "user-1" });
      expect(prisma.chatConversation.upsert).not.toHaveBeenCalled();
    });

    it("saveQuizMessage keeps rev 6 when rev 5 arrives after it", async () => {
      stored(msg("u1"), quizMessage(6));
      await saveQuiz(quizMessage(5));
      expect(written()).toEqual([msg("u1"), quizMessage(6)]);
    });

    it("saveQuizMessage appends a stopped quiz after its own user message", async () => {
      stored(msg("u0"), msg("u1"));
      await saveQuiz(quizMessage(1));
      expect(written()).toEqual([msg("u0"), msg("u1"), quizMessage(1)]);
    });

    it("saveQuizMessage leaves a newer chat alone", async () => {
      stored(msg("u8"), msg("u9"));
      expect(await saveQuiz(quizMessage(1))).toEqual({ success: true });
      expect(prisma.chatConversation.updateMany).not.toHaveBeenCalled();
    });

    it("saveQuizMessage writes nothing after Clear", async () => {
      expect(await saveQuiz(quizMessage(1))).toEqual({ success: true });
      expect(prisma.chatConversation.updateMany).not.toHaveBeenCalled();
      expect(prisma.chatConversation.upsert).not.toHaveBeenCalled();
    });

    it("saveQuizMessage does not overwrite an unreadable chat", async () => {
      (prisma.chatConversation.findUnique as any).mockResolvedValue({ messages: "{ not json" });
      await saveQuiz(quizMessage(1));
      expect(prisma.chatConversation.updateMany).not.toHaveBeenCalled();
    });

    it.each([
      ["a user message", { ...quizMessage(1), role: "user" }],
      ["a message with no quiz", { ...msg("a1"), role: "assistant" }],
      ["a malformed quiz", { id: "a1", role: "assistant", parts: [{ type: "data-quiz", id: "c1", data: {} }] }],
      ["a message without parts", { id: "a1", role: "assistant" }],
      ["a message without an id", { ...quizMessage(1), id: undefined }],
      ["nothing", null],
    ])("saveQuizMessage rejects %s", async (_label, message) => {
      stored(msg("u1"));
      expect((await saveQuiz(message)).success).toBe(false);
      expect(prisma.chatConversation.updateMany).not.toHaveBeenCalled();
    });

    it("saveQuizMessage keeps the stored message limit", async () => {
      const max = APP_CONSTANTS.AGENT_CHAT_MAX_STORED_MESSAGES;
      stored(...Array.from({ length: max }, (_, i) => msg(`m${i}`)));
      await saveQuiz(quizMessage(1), `m${max - 1}`);
      const messages = written();
      expect(messages).toHaveLength(max);
      expect(messages.at(-1).id).toBe("a1");
    });

    it("both whole-chat savers keep newer stored answers", async () => {
      stored(msg("u1"), quizMessage(6));
      await saveChatConversation([msg("u1"), quizMessage(2), msg("u2")] as any);
      const { create, update } = (prisma.chatConversation.upsert as any).mock.calls[0][0];
      const expected = [msg("u1"), quizMessage(6), msg("u2")];
      expect(JSON.parse(create.messages)).toEqual(expected);
      expect(JSON.parse(update.messages)).toEqual(expected);

      await updateChatConversation([msg("u1"), quizMessage(2), msg("u2")] as any);
      expect(written()).toEqual(expected);
    });

    it.each([["broken JSON", "{ not json"], ["something else", '{"a":1}'], ["a list of nothing", "[null]"]])(
      "an unreadable stored chat (%s) does not block either saver", async (_label, messages) => {
        (prisma.chatConversation.findUnique as any).mockResolvedValue({ messages });
        expect((await saveChatConversation([quizMessage(2)] as any)).success).toBe(true);
        expect((await updateChatConversation([quizMessage(2)] as any)).success).toBe(true);
        expect(prisma.chatConversation.upsert).toHaveBeenCalledTimes(1);
        expect(written()).toEqual([quizMessage(2)]);
      });

    it("saves run one at a time, so an answer can't slip between a read and its write", async () => {
      let row = JSON.stringify([msg("u1"), quizMessage(1)]);
      const tick = () => new Promise((resolve) => setTimeout(resolve, 1));
      (prisma.chatConversation.findUnique as any).mockImplementation(async () => {
        const messages = row;
        await tick();
        return { messages };
      });
      const write = async (messages: string) => {
        await tick();
        row = messages;
      };
      (prisma.chatConversation.updateMany as any).mockImplementation(({ data }: any) => write(data.messages));
      (prisma.chatConversation.upsert as any).mockImplementation(async ({ update }: any) => {
        await write(update.messages);
        return { id: "conv-1" };
      });

      await Promise.all([
        saveChatConversation([msg("u1"), quizMessage(1), msg("u2")] as any),
        saveQuiz(quizMessage(2)),
        updateChatConversation([msg("u1"), quizMessage(1), msg("u2")] as any),
      ]);
      expect(JSON.parse(row)).toEqual([msg("u1"), quizMessage(2), msg("u2")]);
    });
  });

  it("Clear waits for a save already running, so the save can't bring the chat back", async () => {
    let finishRead = (_row: null) => {};
    (prisma.chatConversation.findUnique as any).mockReturnValueOnce(
      new Promise((resolve) => { finishRead = resolve; }),
    );
    const save = saveChatConversation([msg("a")] as any);
    await vi.waitFor(() => expect(prisma.chatConversation.findUnique).toHaveBeenCalled());
    const clear = clearChatConversation();
    await new Promise((resolve) => setTimeout(resolve, 0));
    finishRead(null);
    await Promise.all([save, clear]);

    const [saved] = (prisma.chatConversation.upsert as any).mock.invocationCallOrder;
    const [deleted] = (prisma.chatConversation.deleteMany as any).mock.invocationCallOrder;
    expect(deleted).toBeGreaterThan(saved);
  });

  it("every action fails closed without a session", async () => {
    (getCurrentUser as any).mockResolvedValue(null);
    expect((await getChatConversation()).success).toBe(false);
    expect((await saveChatConversation([])).success).toBe(false);
    expect((await updateChatConversation([])).success).toBe(false);
    expect((await saveQuizMessage({ message: msg("a") as any, afterMessageId: "u" })).success).toBe(false);
    expect((await clearChatConversation()).success).toBe(false);
    expect(prisma.chatConversation.upsert).not.toHaveBeenCalled();
    expect(prisma.chatConversation.updateMany).not.toHaveBeenCalled();
    expect(prisma.chatConversation.deleteMany).not.toHaveBeenCalled();
  });
});
