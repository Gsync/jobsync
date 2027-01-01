import type { UIMessage } from "ai";
import {
  findChatAddedJobId,
  resolveJobForAgent,
  resolveJobTarget,
} from "@/lib/agent/steps/jobLookup";
import prisma from "@/lib/db";

vi.mock("@/lib/db", () => ({
  default: { job: { findFirst: vi.fn() } },
}));

const db = prisma as unknown as {
  job: { findFirst: ReturnType<typeof vi.fn> };
};

const job = {
  id: "job-1",
  description: "<p>Build things</p>",
  resumeId: "r9",
  workplaceType: "remote",
  JobTitle: { label: "Senior Backend Engineer" },
  Company: { label: "Northwind Cloud" },
  Location: { label: "Toronto" },
};

describe("resolveJobForAgent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.job.findFirst.mockResolvedValue(job);
  });

  it("returns no_job when there is no page job id", async () => {
    const result = await resolveJobForAgent("user-1", undefined);
    expect(result).toEqual({ status: "no_job" });
    expect(db.job.findFirst).not.toHaveBeenCalled();
  });

  // pageContext is client-supplied, so the userId in the where clause is the
  // only thing standing between the caller and someone else's job.
  it("scopes the lookup to the caller", async () => {
    await resolveJobForAgent("user-1", "job-1");
    expect(db.job.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "job-1", userId: "user-1" } }),
    );
  });

  it("includes the relations convertJobToText reads", async () => {
    await resolveJobForAgent("user-1", "job-1");
    const args = db.job.findFirst.mock.calls[0][0];
    expect(args.include).toEqual({
      JobTitle: true,
      Company: true,
      Location: true,
      Status: true,
    });
  });

  it("returns the job when it belongs to the caller", async () => {
    const result = await resolveJobForAgent("user-1", "job-1");
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.job.id).toBe("job-1");
  });

  it("returns no_job when the id belongs to someone else", async () => {
    db.job.findFirst.mockResolvedValue(null);
    const result = await resolveJobForAgent("user-1", "someone-elses-job");
    expect(result).toEqual({ status: "no_job" });
  });
});

const user = (id: string): UIMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text: id }],
});

const addPart = (state: string, output?: unknown) => ({
  type: "tool-add_job",
  toolCallId: `call-${Math.random()}`,
  state,
  input: {},
  ...(output === undefined ? {} : { output }),
});

const assistant = (id: string, ...parts: unknown[]): UIMessage =>
  ({ id, role: "assistant", parts }) as unknown as UIMessage;

const created = (jobId: string) =>
  addPart("output-available", { created: true, jobId, resolutions: [] });

describe("findChatAddedJobId", () => {
  it("returns the jobId of a created add", () => {
    const messages = [user("u1"), assistant("a1", created("job-7")), user("u2")];
    expect(findChatAddedJobId(messages)).toBe("job-7");
  });

  it("returns duplicateOf.id when the add hit an existing job", () => {
    const output = {
      created: false,
      duplicateOf: { id: "job-3", title: "T", company: "C" },
      resolutions: [],
    };
    const messages = [
      user("u1"),
      assistant("a1", addPart("output-available", output)),
    ];
    expect(findChatAddedJobId(messages)).toBe("job-3");
  });

  it("returns the newer of two resolved adds", () => {
    const messages = [
      user("u1"),
      assistant("a1", created("job-1")),
      user("u2"),
      assistant("a2", created("job-2")),
    ];
    expect(findChatAddedJobId(messages)).toBe("job-2");
  });

  it.each([
    ["output-error"],
    ["output-denied"],
    ["approval-requested"],
    ["input-available"],
  ])("skips a part in %s state", (state) => {
    const messages = [
      user("u1"),
      assistant("a1", addPart(state, { created: true, jobId: "job-9" })),
    ];
    expect(findChatAddedJobId(messages)).toBeUndefined();
  });

  it("skips outputs carrying a validationError", () => {
    const output = { created: false, validationError: "bad", resolutions: [] };
    const messages = [
      user("u1"),
      assistant("a1", addPart("output-available", output)),
    ];
    expect(findChatAddedJobId(messages)).toBeUndefined();
  });

  it("does not let a newer failed add hide an older resolved one", () => {
    const failed = addPart("output-available", {
      created: false,
      validationError: "bad",
      resolutions: [],
    });
    const messages = [
      user("u1"),
      assistant("a1", created("job-1")),
      user("u2"),
      assistant("a2", failed),
    ];
    expect(findChatAddedJobId(messages)).toBe("job-1");
  });

  it.each([["x"], [{ jobId: 42 }], [{ duplicateOf: {} }], [null]])(
    "ignores the malformed output %j without throwing",
    (output) => {
      const messages = [
        user("u1"),
        assistant("a1", addPart("output-available", output)),
      ];
      expect(findChatAddedJobId(messages)).toBeUndefined();
    },
  );

  it.each(["start_quiz", "add_question"])("does not count a %s click", (toolName) => {
    const click = (id: string) => ({
      id, role: "user", parts: [{ type: "data-direct-invoke", data: { toolName, input: {} } }],
    }) as unknown as UIMessage;
    const messages = [
      assistant("a1", created("job-1")),
      ...["c1", "c2", "c3", "c4", "c5"].map(click),
      user("u1"),
    ];
    expect(findChatAddedJobId(messages)).toBe("job-1");
  });

  it("finds an add followed by 5 user messages", () => {
    const messages = [
      assistant("a1", created("job-1")),
      ...["u1", "u2", "u3", "u4", "u5"].map(user),
    ];
    expect(findChatAddedJobId(messages)).toBe("job-1");
  });

  it("drops an add followed by 6 user messages", () => {
    const messages = [
      assistant("a1", created("job-1")),
      ...["u1", "u2", "u3", "u4", "u5", "u6"].map(user),
    ];
    expect(findChatAddedJobId(messages)).toBeUndefined();
  });
});

const rows: Record<string, unknown> = {
  "job-1": {
    id: "job-1",
    JobTitle: { label: "Backend Engineer" },
    Company: { label: "Northwind" },
  },
  "job-2": {
    id: "job-2",
    JobTitle: { label: "Frontend Engineer" },
    Company: { label: "Contoso" },
  },
};

describe("resolveJobTarget", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.job.findFirst.mockImplementation(
      async ({ where }: { where: { id: string; userId: string } }) =>
        where.userId === "user-1" ? (rows[where.id] ?? null) : null,
    );
  });

  const queriedIds = () =>
    db.job.findFirst.mock.calls.map((call) => call[0].where.id);

  it("returns no_job without a query when there are no ids", async () => {
    expect(await resolveJobTarget("user-1", {})).toEqual({ status: "no_job" });
    expect(db.job.findFirst).not.toHaveBeenCalled();
  });

  it("reads the open page job", async () => {
    const result = await resolveJobTarget("user-1", { pageJobId: "job-1" });
    expect(result).toMatchObject({ status: "ok", source: "open_page" });
  });

  it("reads the chat-added job", async () => {
    const result = await resolveJobTarget("user-1", { addedJobId: "job-2" });
    expect(result).toMatchObject({ status: "ok", source: "added_in_chat" });
  });

  it("queries once and reports open_page when both ids are the same", async () => {
    const result = await resolveJobTarget("user-1", {
      pageJobId: "job-1",
      addedJobId: "job-1",
    });
    expect(db.job.findFirst).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", source: "open_page" });
  });

  // The add card links to the job, so "the one I just added" can arrive from its page
  it("reads the added job when it is also the open page and source is added_in_chat", async () => {
    const result = await resolveJobTarget("user-1", {
      pageJobId: "job-1",
      addedJobId: "job-1",
      source: "added_in_chat",
    });
    expect(queriedIds()).toEqual(["job-1"]);
    expect(result).toMatchObject({ status: "ok", source: "added_in_chat" });
  });

  it("asks for a selection when two different jobs both resolve", async () => {
    const result = await resolveJobTarget("user-1", {
      pageJobId: "job-1",
      addedJobId: "job-2",
    });
    expect(result).toEqual({
      status: "needs_selection",
      jobs: [
        { source: "open_page", title: "Backend Engineer", company: "Northwind" },
        { source: "added_in_chat", title: "Frontend Engineer", company: "Contoso" },
      ],
    });
  });

  it("reads the survivor when the other id is foreign or deleted", async () => {
    const result = await resolveJobTarget("user-1", {
      pageJobId: "someone-elses-job",
      addedJobId: "job-2",
    });
    expect(result).toMatchObject({ status: "ok", source: "added_in_chat" });
  });

  it("does not fall back when source names an absent candidate", async () => {
    const result = await resolveJobTarget("user-1", {
      addedJobId: "job-2",
      source: "open_page",
    });
    expect(result).toEqual({ status: "no_job", source: "open_page" });
    expect(db.job.findFirst).not.toHaveBeenCalled();
  });

  it("reads only the added id for source added_in_chat", async () => {
    const result = await resolveJobTarget("user-1", {
      pageJobId: "job-1",
      addedJobId: "job-2",
      source: "added_in_chat",
    });
    expect(queriedIds()).toEqual(["job-2"]);
    expect(result).toMatchObject({ status: "ok", source: "added_in_chat" });
  });

  it("reads only this call's page id for source open_page", async () => {
    const result = await resolveJobTarget("user-1", {
      pageJobId: "job-1",
      addedJobId: "job-2",
      source: "open_page",
    });
    expect(queriedIds()).toEqual(["job-1"]);
    expect(result).toMatchObject({ status: "ok", source: "open_page" });
  });

  it("scopes every query to the caller", async () => {
    await resolveJobTarget("user-1", { pageJobId: "job-1", addedJobId: "job-2" });
    for (const [args] of db.job.findFirst.mock.calls) {
      expect(args.where).toEqual({ id: expect.any(String), userId: "user-1" });
    }
  });
});
