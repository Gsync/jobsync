import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AGENT_PASTE_PART_TYPE } from "@/models/agent.model";

const chat = {
  messages: [] as any[],
  status: "ready" as string,
  sendMessage: vi.fn(),
  seedExchange: vi.fn(),
  preflight: { ok: true },
  regenerate: vi.fn(),
  resumeStream: vi.fn(),
  addToolApprovalResponse: vi.fn(),
  interruptedTurn: false,
  stoppedReplies: new Map<string, string>(),
  dismissInterrupted: vi.fn(),
  toolStreams: {} as Record<string, string>,
  quiz: { read: () => undefined },
};
vi.mock("@/components/agent/AgentChatProvider", () => ({
  useAgentChat: () => chat,
}));
vi.mock("@/components/TipTapContentViewer", () => ({
  TipTapContentViewer: ({ content }: { content: string }) => (
    <div data-testid="tiptap-content" dangerouslySetInnerHTML={{ __html: content }} />
  ),
}));

import { AgentChatMessages } from "@/components/agent/AgentChatMessages";

const toolPart = (state: string, extra: Record<string, unknown> = {}) => ({
  type: "tool-add_job",
  toolCallId: "c1",
  state,
  input: { company: "Acme", jobTitle: "Platform Engineer" },
  ...extra,
});

const assistant = (parts: any[]) => ({ id: "a1", role: "assistant", parts });
const user = (parts: any[]) => ({ id: "u1", role: "user", parts });

const posting = "Senior Platform Engineer at Acme. We run payments reliability.";

describe("AgentChatMessages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.messages = [];
    chat.status = "ready";
    chat.preflight.ok = true;
    chat.interruptedTurn = false;
    chat.stoppedReplies = new Map();
    chat.toolStreams = {};
  });

  it("renders the running card while the tool input is still arriving", () => {
    chat.messages = [assistant([toolPart("input-available")])];
    render(<AgentChatMessages />);
    expect(screen.getByText(/preparing to add a job/i)).toBeInTheDocument();
  });

  it("renders the approval card for approval-requested", () => {
    chat.messages = [
      assistant([toolPart("approval-requested", { approval: { id: "ap1" } })]),
    ];
    render(<AgentChatMessages />);
    expect(screen.getByText("Needs approval")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeInTheDocument();
  });

  it("renders the result card for output-available", () => {
    chat.messages = [
      assistant([
        toolPart("output-available", {
          output: { created: true, jobId: "j1", resolutions: [] },
        }),
      ]),
    ];
    render(<AgentChatMessages />);
    expect(screen.getByText(/added/i)).toBeInTheDocument();
    expect(screen.queryByText("Needs approval")).not.toBeInTheDocument();
  });

  it("feeds the approval card the pasted text from the same thread", () => {
    chat.messages = [
      user([
        { type: "text", text: "add this" },
        {
          type: AGENT_PASTE_PART_TYPE,
          id: "p1",
          data: {
            id: "p1",
            text: posting,
            chars: posting.length,
            truncated: false,
          },
        },
      ]),
      assistant([toolPart("approval-requested", { approval: { id: "ap1" } })]),
    ];
    render(<AgentChatMessages />);
    expect(screen.getByText(/pasted verbatim/i)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(posting.slice(0, 30)))).toBeInTheDocument();
  });

  describe("a failed tool card", () => {
    const CHOICE_FAILED = "This choice couldn't be applied. Reply with what you'd like to do.";
    const failed = (type: string, errorText: string) =>
      assistant([{ type, toolCallId: "c1", state: "output-error", input: {}, errorText }]);

    it("shows a failed question choice's own copy", () => {
      chat.messages = [failed("tool-add_question", CHOICE_FAILED)];
      render(<AgentChatMessages />);
      expect(screen.getByText(CHOICE_FAILED)).toBeInTheDocument();
      expect(screen.queryByText(/could not be completed/i)).not.toBeInTheDocument();
    });

    it.each([
      ["tool-add_question", "Invalid input: questions must contain at least 1 item"],
      ["tool-add_job", CHOICE_FAILED],
    ])("keeps the generic copy for %s with any other error", (type, errorText) => {
      chat.messages = [failed(type, errorText)];
      render(<AgentChatMessages />);
      expect(screen.getByText("That could not be completed. Try asking again.")).toBeInTheDocument();
      expect(screen.queryByText(errorText)).not.toBeInTheDocument();
    });
  });

  it("offers Continue on an interrupted turn and calls regenerate only on click", async () => {
    chat.interruptedTurn = true;
    chat.messages = [assistant([{ type: "text", text: "half a s" }])];
    render(<AgentChatMessages />);

    expect(chat.regenerate).not.toHaveBeenCalled();
    expect(chat.resumeStream).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(chat.regenerate).toHaveBeenCalled();
    expect(chat.resumeStream).not.toHaveBeenCalled();
  });

  it("lets the interrupted notice be dismissed", async () => {
    chat.interruptedTurn = true;
    chat.messages = [assistant([{ type: "text", text: "half a s" }])];
    render(<AgentChatMessages />);
    await userEvent.click(screen.getByRole("button", { name: /dismiss/i }));
    expect(chat.dismissInterrupted).toHaveBeenCalled();
  });

  it("offers Continue when a seeded transcript ends with a user message", () => {
    chat.messages = [user([{ type: "text", text: "add a job" }])];
    render(<AgentChatMessages />);
    expect(screen.getByRole("button", { name: /continue/i })).toBeInTheDocument();
  });

  it("does not offer Continue while the reply is still in flight", () => {
    chat.status = "submitted";
    chat.messages = [user([{ type: "text", text: "add a job" }])];
    render(<AgentChatMessages />);
    expect(
      screen.queryByRole("button", { name: /continue/i }),
    ).not.toBeInTheDocument();
  });

  it("does not offer Continue after a completed assistant turn", () => {
    chat.messages = [
      user([{ type: "text", text: "add a job" }]),
      assistant([{ type: "text", text: "Done." }]),
    ];
    render(<AgentChatMessages />);
    expect(
      screen.queryByRole("button", { name: /continue/i }),
    ).not.toBeInTheDocument();
  });

  it("shows the thinking row while the first assistant part is still pending", () => {
    chat.status = "submitted";
    chat.messages = [user([{ type: "text", text: "add a job" }])];
    render(<AgentChatMessages />);
    expect(screen.getByText(/thinking/i)).toBeInTheDocument();
  });

  it("shows the thinking row after a tool result while the reply is composed", () => {
    chat.status = "streaming";
    chat.messages = [
      assistant([
        toolPart("output-available", {
          output: { created: true, jobId: "j1", resolutions: [] },
        }),
      ]),
    ];
    render(<AgentChatMessages />);
    expect(screen.getByText(/thinking/i)).toBeInTheDocument();
  });

  it("does not double up on the running card, which spins already", () => {
    chat.status = "streaming";
    chat.messages = [assistant([toolPart("input-available")])];
    render(<AgentChatMessages />);
    expect(screen.getByText(/preparing to add a job/i)).toBeInTheDocument();
    expect(screen.queryByText(/thinking/i)).not.toBeInTheDocument();
  });

  it("does not show the thinking row while an approval is on screen", () => {
    chat.status = "streaming";
    chat.messages = [
      assistant([toolPart("approval-requested", { approval: { id: "ap1" } })]),
    ];
    render(<AgentChatMessages />);
    expect(screen.queryByText(/thinking/i)).not.toBeInTheDocument();
  });

  it("does not show the thinking row once text is arriving", () => {
    chat.status = "streaming";
    chat.messages = [assistant([{ type: "text", text: "I found the" }])];
    render(<AgentChatMessages />);
    expect(screen.queryByText(/thinking/i)).not.toBeInTheDocument();
  });

  it("does not show the thinking row on a settled transcript", () => {
    chat.messages = [
      user([{ type: "text", text: "add a job" }]),
      assistant([{ type: "text", text: "Done." }]),
    ];
    render(<AgentChatMessages />);
    expect(screen.queryByText(/thinking/i)).not.toBeInTheDocument();
  });

  it("renders assistant text as plain text, never as markdown media", () => {
    chat.messages = [
      assistant([{ type: "text", text: "![x](http://evil/a.png)" }]),
    ];
    const { container } = render(<AgentChatMessages />);
    expect(container.innerHTML).not.toContain("<img");
    expect(screen.getByTestId("tiptap-content")).toHaveTextContent(
      "![x](http://evil/a.png)",
    );
  });

  it("renders assistant markdown as formatted HTML", () => {
    chat.messages = [
      assistant([{ type: "text", text: "## Summary\n\n- one\n- two" }]),
    ];
    render(<AgentChatMessages />);
    const rendered = screen.getByTestId("tiptap-content");
    expect(rendered.innerHTML).toContain("<h2>Summary</h2>");
    expect(rendered.innerHTML).toContain("<li>one</li>");
  });

  it("leaves user text unformatted", () => {
    chat.messages = [user([{ type: "text", text: "## not a heading" }])];
    render(<AgentChatMessages />);
    expect(screen.queryByTestId("tiptap-content")).not.toBeInTheDocument();
    expect(screen.getByText("## not a heading")).toBeInTheDocument();
  });

  it("does not render a link the model emitted", () => {
    chat.messages = [
      assistant([{ type: "text", text: "[click](https://evil.example/?d=x)" }]),
    ];
    render(<AgentChatMessages />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  // think:true means reasoning parts now reach the client. They are the
  // model's scratchpad, not its answer, and must never render as prose.
  it("renders nothing for a reasoning part", () => {
    chat.messages = [
      assistant([
        { type: "reasoning", text: "The user pasted a posting, so I omit jobDescription." },
        { type: "text", text: "Added." },
      ]),
    ];
    render(<AgentChatMessages />);
    expect(screen.getByText("Added.")).toBeInTheDocument();
    expect(screen.queryByText(/omit jobDescription/)).not.toBeInTheDocument();
  });

  // The transcript no longer parses assistant prose for a SCORES line at all
  // — the card comes from the tool part. A model that emits one anyway is
  // rendered as the plain text it is.
  it("renders no score card for a scores line in assistant prose", () => {
    chat.messages = [
      assistant([
        {
          type: "text",
          text: "SCORES: overall=78 impact=72 clarity=81 ats=69\n\nSolid resume.",
        },
      ]),
    ];
    render(<AgentChatMessages />);
    expect(screen.queryByText("Impact")).not.toBeInTheDocument();
  });

  it("renders a follow-up answer with no score card", () => {
    chat.messages = [
      assistant([
        { type: "text", text: "Your ATS score is held back by the tables." },
      ]),
    ];
    render(<AgentChatMessages />);
    expect(screen.queryByText("Impact")).not.toBeInTheDocument();
  });

  const reviewRunning = {
    type: "tool-review_resume",
    toolCallId: "rv1",
    state: "input-available",
    input: {},
  } as any;

  const progress = (id: string, steps: string[]) =>
    ({ type: "data-tool-progress", id, data: { steps } }) as any;
  const REVIEW = ["resume", "prepare", "generate", "check", "save"];
  const rows = () => screen.getAllByRole("listitem").map((row) => row.textContent);
  const marks = (container: HTMLElement) =>
    [...container.querySelectorAll("[data-mark]")].map((m) => m.getAttribute("data-mark"));

  it("shows timings on checked steps, including the final step once the result arrives", () => {
    const timed = progress("rv1", REVIEW);
    timed.data.durationSeconds = { generate: 26, save: 1 };
    chat.status = "streaming";
    chat.messages = [assistant([reviewRunning, timed])];
    const view = render(<AgentChatMessages />);
    expect(screen.getByText("Generating review…").closest("li")).toHaveTextContent("26s");
    expect(screen.queryByText(/1s/)).not.toBeInTheDocument();

    chat.status = "ready";
    chat.messages = [assistant([
      { ...reviewRunning, state: "output-available", output: { status: "ok", saved: true, body: "Done." } },
      timed,
    ])];
    view.rerender(<AgentChatMessages />);
    expect(screen.getByText("Saving review…").closest("li")).toHaveTextContent("1s");
  });

  it("shows a review's steps from its progress part", () => {
    chat.status = "streaming";
    chat.messages = [
      user([{ type: "text", text: "Review Design Resume" }]),
      assistant([reviewRunning, progress("rv1", ["resume", "prepare"])]),
    ];
    const view = render(<AgentChatMessages />);
    expect(rows()).toEqual(["Loading resume…", "Preparing resume text…"]);
    expect(screen.getByText("review_resume")).toAppearBefore(screen.getByText("Loading resume…"));
    expect(screen.getByText("Preparing resume text…").closest("li")).toHaveAttribute("aria-current", "step");
    expect(screen.queryByText("Thinking…")).not.toBeInTheDocument();

    chat.toolStreams.rv1 = "SCORES: overall=78 impact=72 clarity=81 ats=69\n\nClear summary.";
    chat.messages[1] = assistant([reviewRunning, progress("rv1", REVIEW.slice(0, 4))]);
    view.rerender(<AgentChatMessages />);
    expect(screen.getByText("Clear summary.")).toAppearBefore(screen.getByText("Extracting scores…"));
    expect(screen.getByText("Generating review…")).toAppearBefore(screen.getByText("Clear summary."));
    expect(screen.getByText("Extracting scores…").closest("li")).toHaveAttribute("aria-current", "step");

    const output = { status: "ok", saved: true, body: "Clear summary." };
    chat.status = "ready";
    chat.messages[1] = assistant([
      { ...reviewRunning, state: "output-available", output }, progress("rv1", REVIEW),
    ]);
    view.rerender(<AgentChatMessages />);
    expect(rows()).toEqual([
      "Loading resume…", "Preparing resume text…", "Generating review…",
      "Extracting scores…", "Saving review…",
    ]);
    expect(screen.getByText("Clear summary.")).toAppearBefore(screen.getByText("Extracting scores…"));
    expect(view.container.querySelector('[aria-current="step"]')).toBeNull();
    expect(marks(view.container).every((m) => m === "done")).toBe(true);
  });

  it("keeps two tool calls' steps apart", () => {
    chat.messages = [assistant([
      { ...reviewRunning, state: "output-available", output: { status: "needs_selection", resumes: [{ id: "r1", title: "A" }] } },
      progress("rv1", ["resume"]),
      { type: "tool-review_resume", toolCallId: "rv2", state: "output-available", input: {}, output: { status: "ok", saved: true, body: "Done." } },
      progress("rv2", REVIEW),
    ])];
    render(<AgentChatMessages />);
    expect(screen.getAllByText("Loading resume…")).toHaveLength(2);
    expect(screen.getAllByText("Saving review…")).toHaveLength(1);
  });

  it("labels a pending direct invoke with the tool's running label", () => {
    chat.status = "submitted";
    chat.messages = [user([
      { type: "text", text: "Review Design Resume" },
      { type: "data-direct-invoke", data: { toolName: "review_resume", input: {} } },
    ])];
    render(<AgentChatMessages />);
    expect(screen.getByText("Reviewing your resume…")).toBeInTheDocument();
    expect(screen.getByText("review_resume")).toBeInTheDocument();
    expect(screen.queryByText("Thinking…")).not.toBeInTheDocument();
  });

  it("shows a warm-colored spinner while the assistant is thinking", () => {
    chat.status = "submitted";
    chat.messages = [user([{ type: "text", text: "Review Design Resume" }])];
    render(<AgentChatMessages />);

    const spinner = screen.getByText("Thinking…").parentElement?.querySelector("svg");
    expect(spinner).toHaveClass("animate-spin", "text-orange-600", "dark:text-amber-500");
  });

  it("shows no Thinking… while a tool's progress part is the tail", () => {
    chat.status = "streaming";
    chat.messages = [assistant([reviewRunning, progress("rv1", ["resume"])])];
    const view = render(<AgentChatMessages />);
    expect(screen.queryByText("Thinking…")).not.toBeInTheDocument();

    chat.messages = [assistant([
      toolPart("approval-responded", { approval: { id: "ap1", approved: true } }),
      progress("c1", ["resolve"]),
    ])];
    view.rerender(<AgentChatMessages />);
    expect(screen.queryByText("Thinking…")).not.toBeInTheDocument();
  });

  it("adds nothing under a finished quiz: no Thinking… and no Continue", () => {
    const quiz = assistant([{
      type: "tool-start_quiz", toolCallId: "q1", state: "output-available", input: {},
      output: { status: "ok", jobTitle: "Engineer", company: "Acme", questionCount: 4, requested: 10 },
    }]);
    chat.status = "streaming";
    chat.messages = [quiz];
    const view = render(<AgentChatMessages />);
    expect(screen.queryByText("Thinking…")).not.toBeInTheDocument();

    // Continue regenerates the reply, which would discard the quiz
    chat.status = "ready";
    chat.interruptedTurn = true;
    view.rerender(<AgentChatMessages />);
    expect(screen.queryByRole("button", { name: /continue/i })).not.toBeInTheDocument();
  });

  it("marks a review interrupted when the reply was stopped", () => {
    chat.stoppedReplies = new Map([["a1", "interrupted"]]);
    chat.messages = [assistant([reviewRunning, progress("rv1", ["resume", "prepare"])])];
    const { container } = render(<AgentChatMessages />);
    expect(screen.getByText("Interrupted.")).toBeInTheDocument();
    expect(marks(container)).toEqual(["done", "interrupted"]);
    expect(container.querySelector('[aria-current="step"]')).toBeNull();
  });

  it("marks a review timed out when the server reported the deadline", () => {
    chat.stoppedReplies = new Map([["a1", "timedOut"]]);
    chat.messages = [assistant([reviewRunning, progress("rv1", ["resume", "prepare"])])];
    render(<AgentChatMessages />);
    expect(screen.getByText("Timed out.")).toBeInTheDocument();
    expect(screen.queryByText("Interrupted.")).not.toBeInTheDocument();
  });

  it.each([
    ["generation_failed", { status: "generation_failed", title: "Resume", reason: "Could not generate." }],
    ["unreadable", { status: "unreadable", title: "Resume", reason: "Missing content." }],
  ])("marks the step a %s review broke at with a failure icon", (_, output) => {
    chat.messages = [assistant([
      { ...reviewRunning, state: "output-available", output }, progress("rv1", ["resume", "prepare"]),
    ])];
    const { container } = render(<AgentChatMessages />);
    expect(marks(container)).toEqual(["done", "failed"]);
    expect(container.querySelector('[aria-current="step"]')).toBeNull();
  });

  it("keeps a neutral mark when the review stops to ask for a resume", () => {
    chat.messages = [assistant([
      { ...reviewRunning, state: "output-available", output: {
        status: "needs_selection", resumes: [{ id: "r1", title: "A" }, { id: "r2", title: "B" }],
      } },
      progress("rv1", ["resume"]),
    ])];
    const { container } = render(<AgentChatMessages />);
    expect(marks(container)).toEqual(["answer"]);
  });

  it("marks a review that timed out, distinct from interrupted", () => {
    chat.messages = [assistant([
      { ...reviewRunning, state: "output-available", output: {
        status: "generation_failed", timedOut: true, title: "Resume", reason: "The review timed out.",
      } },
      progress("rv1", ["resume", "prepare", "generate"]),
    ])];
    render(<AgentChatMessages />);
    expect(screen.getByText("Timed out.")).toBeInTheDocument();
    expect(screen.queryByText("Interrupted.")).not.toBeInTheDocument();
  });

  it("shows a save error after the review and the save attempt", () => {
    chat.messages = [assistant([
      { ...reviewRunning, state: "output-available", output: {
        status: "ok", body: "Clear summary.", saved: false, saveError: "Storage unavailable.",
      } },
      progress("rv1", REVIEW),
    ])];
    const { container } = render(<AgentChatMessages />);
    expect(screen.getByText("Clear summary.")).toAppearBefore(screen.getByText("Saving review…"));
    expect(screen.getByText(/Review not saved — Storage unavailable/)).toBeInTheDocument();
    expect(marks(container).at(-1)).toBe("failed");
  });

  it("renders the review as it streams, before the tool result exists", () => {
    chat.status = "streaming";
    chat.toolStreams = {
      rv1: "SCORES: overall=78 impact=72 clarity=81 ats=69\n\n## Summary\n\nSolid.",
    };
    chat.messages = [assistant([reviewRunning])];
    const { container } = render(<AgentChatMessages />);
    expect(screen.getByText("Impact")).toBeInTheDocument();
    expect(screen.queryByText(/SCORES:/)).not.toBeInTheDocument();
    const summary = container.querySelector('[data-section="summary"] [data-tone="info"]');
    expect(summary).toContainElement(screen.getByRole("heading", { name: "Summary" }));
    expect(summary).toContainElement(screen.getByText("Solid."));
  });

  it("shows the running card until the first review token arrives", () => {
    chat.status = "streaming";
    chat.toolStreams = {};
    chat.messages = [assistant([reviewRunning])];
    render(<AgentChatMessages />);
    expect(screen.getByText(/reviewing your resume/i)).toBeInTheDocument();
  });

  it("renders a running match_job from its streamed text", () => {
    chat.toolStreams = {
      m1: "SCORES: match=72 recommendation=good\n\n## Summary\n\nStreaming.",
    };
    chat.messages = [
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-match_job",
            toolCallId: "m1",
            state: "input-available",
            input: {},
          },
        ],
      },
    ] as any;
    render(<AgentChatMessages />);
    expect(screen.getByText(/Streaming\./i)).toBeInTheDocument();
    expect(screen.queryByText(/SCORES:/)).not.toBeInTheDocument();
  });

  it("renders a running generate_cover_letter from its streamed text", () => {
    chat.toolStreams = {
      c1: "<think>planning</think>Dear Hiring Manager,\n\nI am writing.",
    };
    chat.messages = [
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-generate_cover_letter",
            toolCallId: "c1",
            state: "input-available",
            input: {},
          },
        ],
      },
    ] as any;
    render(<AgentChatMessages />);
    expect(screen.getByText(/Dear Hiring Manager/i)).toBeInTheDocument();
    expect(screen.queryByText(/planning/)).not.toBeInTheDocument();
  });

  describe("held questions followed by silence", () => {
    const cand = (id: string, question: string, hasAnswer: boolean, canReplace?: boolean) =>
      ({ id, question, score: 0.5, hasAnswer, ...(canReplace === undefined ? {} : { canReplace }) });
    const similar = (index: number, question: string, candidates: any[], hasIncomingAnswer?: boolean) =>
      ({ index, question, status: "similar", candidates, saved: false, ...(hasIncomingAnswer === undefined ? {} : { hasIncomingAnswer }) });
    const call = (id: string, questions: any[], items: any[]) => ({
      type: "tool-add_question", toolCallId: id, state: "output-available",
      input: { questions }, output: { items, note: "Not saved yet: 1." },
    });
    const thought = { type: "reasoning", text: "I should ask the user what to do." };
    const waiting = () => screen.queryByRole("note", { name: "Questions waiting on your reply" });
    const DEPLOY = "How do you handle a failing deployment?";

    it("offers each target's own choices after a held result with only reasoning", () => {
      chat.messages = [assistant([
        call("c1", [{ question: DEPLOY, answer: "Roll back first." }], [similar(1, DEPLOY, [
          cand("q-1", "How do you handle a failing deploy?", true, true),
          cand("q-2", "How do you handle a broken release?", false, false),
        ], true)]),
        thought,
      ])];
      render(<AgentChatMessages />);
      const note = waiting()!;
      expect(note).toHaveTextContent(DEPLOY);
      const group = (name: string) => within(note).getByRole("group", { name });
      const first = within(group("How do you handle a failing deploy?"));
      const second = within(group("How do you handle a broken release?"));
      expect(first.getByRole("button", { name: "add below the saved answer" })).toBeEnabled();
      expect(first.getByRole("button", { name: "replace the saved answer" })).toBeEnabled();
      expect(second.getByRole("button", { name: "add your answer as its first answer" })).toBeEnabled();
      expect(second.queryByRole("button", { name: /replace/ })).toBeNull();
      expect(group(DEPLOY)).toContainElement(screen.getByRole("button", { name: "save as new" }));
      expect(group(DEPLOY)).toContainElement(screen.getByRole("button", { name: "skip" }));
    });

    it("lists only the held items of a mixed batch, each with its own choices", () => {
      chat.messages = [assistant([
        call("c1", [
          { question: "Tell me about yourself" },
          { question: "Why Postgres over Mongo?", answer: "Relational integrity." },
          { question: "Why do you want to leave your job?" },
        ], [
          { index: 1, question: "Tell me about yourself", status: "saved", tags: [], droppedTags: [], saved: true },
          { index: 2, question: "Why Postgres over Mongo?", status: "exists", saved: false,
            existing: { id: "q-3", question: "Why Postgres over Mongo?", hasAnswer: true, canReplace: false } },
          similar(3, "Why do you want to leave your job?", [cand("q-4", "Why do you want to work here?", false, false)], false),
        ]),
        thought,
      ])];
      render(<AgentChatMessages />);
      const note = waiting()!;
      expect(note).not.toHaveTextContent("Tell me about yourself");
      expect(note).toHaveTextContent("Why Postgres over Mongo?");
      expect(note).toHaveTextContent("add below the saved answer");
      expect(note).not.toHaveTextContent("replace");
      expect(note).toHaveTextContent("Why do you want to leave your job?");
      expect(note).not.toHaveTextContent("first answer");
    });

    it("drops a question a later re-call settled and keeps the other", () => {
      chat.messages = [assistant([
        call("c1", [{ question: "Question A here" }, { question: "Question B here" }], [
          similar(1, "Question A here", [cand("q-a", "Saved A", false, false)], false),
          similar(2, "Question B here", [cand("q-b", "Saved B", false, false)], false),
        ]),
        call("c2", [{ question: "Question A here", notSameAs: ["q-a"] }], [
          { index: 1, question: "Question A here", status: "saved", tags: [], droppedTags: [], saved: true },
        ]),
        thought,
      ])];
      render(<AgentChatMessages />);
      const note = waiting()!;
      expect(note).not.toHaveTextContent("Question A here");
      expect(note).toHaveTextContent("Question B here");
    });

    it("updates a shared target once another input adds its answer", () => {
      const saved = "How do you handle a failing deploy?";
      chat.messages = [assistant([
        call("c1", [
          { question: DEPLOY, answer: "Roll back first." },
          { question: "How do you handle a broken deploy?", answer: "Check the logs." },
        ], [
          similar(1, DEPLOY, [cand("q-1", saved, false, false)], true),
          similar(2, "How do you handle a broken deploy?", [cand("q-1", saved, false, false)], true),
        ]),
        call("c2", [{ question: DEPLOY, answer: "Roll back first.", mergeInto: { questionId: "q-1", mode: "append" } }], [
          { index: 1, question: DEPLOY, status: "merged", mode: "append", savedQuestion: saved, hadAnswer: false, tags: [], droppedTags: [], saved: true },
        ]),
        thought,
      ])];
      render(<AgentChatMessages />);
      const note = waiting()!;
      expect(note).not.toHaveTextContent(DEPLOY);
      expect(note).toHaveTextContent("How do you handle a broken deploy?");
      expect(note).toHaveTextContent("add your answer to the saved question");
      expect(note).not.toHaveTextContent("first answer");
      expect(note).toHaveTextContent(/save as new/i);
      expect(note).toHaveTextContent(/skip/i);
    });

    it("claims nothing when a re-call cannot be attributed", () => {
      chat.messages = [assistant([
        call("c1", [{ question: "Question A here" }, { question: "Question B here" }], [
          similar(1, "Question A here", [cand("q-1", "Saved one", true, false)], true),
          similar(2, "Question B here", [cand("q-1", "Saved one", true, false)], true),
        ]),
        call("c2", [{ question: "A reworded question", answer: "Some answer.", mergeInto: { questionId: "q-1", mode: "append" } }], [
          { index: 1, question: "A reworded question", status: "merged", mode: "append", savedQuestion: "Saved one", hadAnswer: true, tags: [], droppedTags: [], saved: true },
        ]),
        thought,
      ])];
      render(<AgentChatMessages />);
      expect(waiting()).not.toBeInTheDocument();
    });

    it("drops a question saved as new under new wording", () => {
      chat.messages = [assistant([
        call("c1", [{ question: "Question A here" }], [similar(1, "Question A here", [cand("q-a", "Saved A", false, false)], false)]),
        call("c2", [{ question: "Question A, reworded", notSameAs: ["q-a"] }], [
          { index: 1, question: "Question A, reworded", status: "saved", tags: [], droppedTags: [], saved: true },
        ]),
        thought,
      ])];
      render(<AgentChatMessages />);
      expect(waiting()).not.toBeInTheDocument();
    });

    it("includes a held question that visible text already covered", () => {
      chat.messages = [assistant([
        call("c1", [{ question: "Question A here" }], [similar(1, "Question A here", [cand("q-a", "Saved A", false, false)], false)]),
        { type: "text", text: "Question A looks like a saved one. Save as new or skip?" },
        call("c2", [{ question: "Question B here" }], [similar(1, "Question B here", [cand("q-b", "Saved B", false, false)], false)]),
        thought,
      ])];
      render(<AgentChatMessages />);
      const note = waiting()!;
      expect(note).toHaveTextContent("Question A here");
      expect(note).toHaveTextContent("Question B here");
    });

    it("keeps an unresolved choice after prose and an unrelated save", () => {
      chat.messages = [assistant([
        call("c1", [{ question: "Question A here" }], [similar(1, "Question A here", [cand("q-a", "Saved A", false, false)], false)]),
        { type: "text", text: "Question A looks like a saved one. Save as new or skip?" },
        call("c2", [{ question: "Question C here" }], [
          { index: 1, question: "Question C here", status: "saved", tags: [], droppedTags: [], saved: true },
        ]),
        thought,
      ])];
      render(<AgentChatMessages />);
      expect(screen.getByRole("button", { name: "save as new" })).toBeEnabled();
    });

    it("invites a reply without inventing choices for a historical result", () => {
      chat.messages = [assistant([
        call("c1", [{ question: DEPLOY, answer: "Roll back first." }], [
          similar(1, DEPLOY, [cand("q-1", "How do you handle a failing deploy?", true)]),
        ]),
        thought,
      ])];
      render(<AgentChatMessages />);
      const note = waiting()!;
      expect(note).toHaveTextContent(DEPLOY);
      expect(note).not.toHaveTextContent("me ");
      expect(note).not.toHaveTextContent("replace");
      expect(note).not.toHaveTextContent(/save as new/i);
    });

    const heldTurn = (extra: any[] = []) => assistant([
      call("c1", [{ question: DEPLOY }], [similar(1, DEPLOY, [cand("q-1", "Saved", false, false)], false)]),
      thought,
      ...extra,
    ]);

    it("sends once beside model prose and gets a fresh ID if the result holds again", async () => {
      const prose = { type: "text", text: "Save as new or skip?" };
      chat.messages = [heldTurn([prose])];
      const view = render(<AgentChatMessages />);
      expect(screen.getByText(prose.text)).toBeVisible();
      const save = () => screen.getByRole("button", { name: "save as new" });
      await userEvent.dblClick(save());
      expect(chat.sendMessage).toHaveBeenCalledTimes(1);
      const parts = chat.sendMessage.mock.calls[0][0].parts;
      expect(parts).toEqual([
        { type: "text", text: `Save “${DEPLOY}” as new` },
        { type: "data-direct-invoke", data: { toolName: "add_question", toolCallId: expect.stringMatching(/^[A-Za-z0-9_-]{1,64}$/),
          input: { questions: [{ question: DEPLOY, notSameAs: ["q-1"] }] } } },
      ]);
      chat.messages.push(user(parts), { ...heldTurn(), id: "a2" });
      view.rerender(<AgentChatMessages />);
      await userEvent.click(save());
      expect(chat.sendMessage.mock.calls[1][0].parts[1].data.toolCallId).not.toBe(parts[1].data.toolCallId);
    });

    const shared = (name: string, copies = 1) => call(name,
      Array.from({ length: copies }, () => ({ question: name, answer: name })),
      [similar(1, name, [cand("target", "Saved question", true, true)], true)]);
    const pick = (row: string, name: string) =>
      within(screen.getByRole("group", { name: row })).getByRole("button", { name });
    const submit = () => screen.getByRole("button", { name: "Save choices" });

    it("preserves pick order and recomputes shared-target permissions after edits", async () => {
      chat.messages = [assistant([shared("First"), shared("Second")])];
      render(<AgentChatMessages />);
      await userEvent.click(pick("First", "replace the saved answer"));
      expect(pick("Second", "add your answer to the saved question")).toBeEnabled();
      await userEvent.click(pick("First", "skip"));
      await userEvent.click(pick("Second", "replace the saved answer"));
      expect(pick("Second", "replace the saved answer")).toHaveAttribute("aria-pressed", "true");
      await userEvent.click(pick("First", "add your answer to the saved question"));
      expect(chat.sendMessage).not.toHaveBeenCalled();
      await userEvent.dblClick(submit());
      expect(chat.sendMessage).toHaveBeenCalledTimes(1);
      expect(chat.sendMessage.mock.calls[0][0].parts[1].data.input.questions).toEqual([
        { question: "Second", answer: "Second", mergeInto: { questionId: "target", mode: "replace" } },
        { question: "First", answer: "First", mergeInto: { questionId: "target", mode: "append" } },
      ]);
    });

    it("names mixed skips in the message and sends only the saved inputs", async () => {
      chat.messages = [assistant([shared("First"), shared("Second")])];
      render(<AgentChatMessages />);
      await userEvent.click(pick("First", "skip"));
      expect(submit()).toBeDisabled();
      await userEvent.click(pick("Second", "save as new"));
      await userEvent.click(submit());
      const [text, invoke] = chat.sendMessage.mock.calls[0][0].parts;
      expect(text.text).toBe("Skip “First”\nSave “Second” as new");
      expect(invoke.data.input.questions).toEqual([{ question: "Second", answer: "Second", notSameAs: ["target"] }]);
    });

    it.each([["First"], ["First", "Second"]])("persists an all-skip exchange starting with %s", async (...names) => {
      chat.messages = [assistant(names.map(name => shared(name)))];
      const view = render(<AgentChatMessages />);
      for (const name of names) await userEvent.click(pick(name, "skip"));
      if (names.length > 1) await userEvent.click(submit());
      expect(chat.sendMessage).not.toHaveBeenCalled();
      expect(chat.seedExchange).toHaveBeenCalledExactlyOnceWith(
        names.map(name => `Skip “${name}”`).join("\n"), `Skipped ${names.map(name => `“${name}”`).join(", ")}.`,
      );
      const [request, reply] = chat.seedExchange.mock.calls[0];
      chat.messages.push(user([{ type: "text", text: request }]), { ...assistant([{ type: "text", text: reply }]), id: "a2" });
      view.rerender(<AgentChatMessages />);
      expect(waiting()).toBeNull();
      expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    });

    it("counts repeats across calls before allowing a batch", () => {
      chat.messages = [assistant([shared("First", 10), shared("Second", 10)])];
      const view = render(<AgentChatMessages />);
      expect(submit()).toBeDisabled();
      chat.messages = [assistant([shared("First", 10), shared("Second", 11)])];
      view.rerender(<AgentChatMessages />);
      expect(within(waiting()!).queryByRole("button")).toBeNull();
      chat.messages[0].parts.push({ type: "text", text: "Which should I save?" });
      view.rerender(<AgentChatMessages />);
      expect(waiting()).toBeNull();
    });

    it.each(["missing inputs", "missing capabilities"])("falls back for the whole batch with %s", reason => {
      const part = shared("Second");
      if (reason === "missing inputs") part.input.questions = [];
      else delete part.output.items[0].candidates[0].canReplace;
      chat.messages = [assistant([shared("First"), part])];
      render(<AgentChatMessages />);
      expect(waiting()).toHaveTextContent("Second");
      expect(within(waiting()!).queryByRole("button")).toBeNull();
    });

    it("disables choices when preflight fails", () => {
      chat.preflight.ok = false;
      chat.messages = [heldTurn()];
      render(<AgentChatMessages />);
      expect(pick(DEPLOY, "save as new")).toBeDisabled();
    });

    it("offers Continue after a click gets a 503", () => {
      chat.status = "error";
      chat.messages = [heldTurn(), user([{ type: "data-direct-invoke", data: { toolName: "add_question" } }])];
      render(<AgentChatMessages />);
      expect(waiting()).toBeNull();
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    });

    it.each(["streaming", "submitted", "error"])("stays out of the way while status is %s", (status) => {
      chat.messages = [heldTurn()];
      chat.status = status;
      render(<AgentChatMessages />);
      expect(waiting()).not.toBeInTheDocument();
    });

    it("stays out of the way on an interrupted or stopped turn", () => {
      chat.messages = [heldTurn()];
      chat.interruptedTurn = true;
      const { unmount } = render(<AgentChatMessages />);
      expect(waiting()).not.toBeInTheDocument();
      unmount();
      chat.interruptedTurn = false;
      chat.stoppedReplies = new Map([["a1", "Stopped"]]);
      render(<AgentChatMessages />);
      expect(waiting()).not.toBeInTheDocument();
    });

    it("stays out of the way once everything settled", () => {
      chat.messages = [assistant([
        call("c1", [{ question: DEPLOY }], [{ index: 1, question: DEPLOY, status: "saved", tags: [], droppedTags: [], saved: true }]),
        thought,
      ])];
      render(<AgentChatMessages />);
      expect(waiting()).not.toBeInTheDocument();
    });

    it("only follows the latest assistant turn", () => {
      chat.messages = [heldTurn(), user([{ type: "text", text: "never mind" }]), { ...assistant([{ type: "text", text: "OK." }]), id: "a2" }];
      render(<AgentChatMessages />);
      expect(waiting()).not.toBeInTheDocument();
    });
  });
});

