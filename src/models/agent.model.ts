import type { UIMessage } from "ai";
import type { AGENT_DATA_AREAS, DirectInvokeToolName } from "@/lib/agent/registry";
import type { CompanyBlock, DescriptionCompleteness } from "@/models/job.model";
import type { JobMatchScores, ResumeScores } from "@/models/ai.schemas";
import type { SaveQuestionInput, SaveQuestionResult } from "@/models/question.model";

// Dependency-free by design: client components import these types, so nothing
// here may pull in Prisma or server-only code. Type-only imports are erased.

export type PageContext = {
  route?: string;
  jobId?: string;
  resumeId?: string;
};

export const AGENT_DIRECT_INVOKE_PART_TYPE = "data-direct-invoke";

// A missing title lets the tool resolve the open page's resume itself; a given
// one beats the page, which is wrong for a button that means "this resume".
export function directInvokeParts(
  text: string,
  toolName: DirectInvokeToolName,
  resumeTitle?: string,
): UIMessage["parts"] {
  return [
    { type: "text", text },
    {
      type: AGENT_DIRECT_INVOKE_PART_TYPE,
      data: { toolName, input: resumeTitle === undefined ? {} : { resumeTitle } },
    },
  ];
}

// A quiz button's own job, sent beside the tool's input so the model never sees
// a job field
export type QuizRequest = { jobId?: string; more?: boolean };

export function quizInvokeParts(text: string, request: QuizRequest): UIMessage["parts"] {
  return [
    { type: "text", text },
    { type: AGENT_DIRECT_INVOKE_PART_TYPE, data: { toolName: "start_quiz", input: {}, ...request } },
  ];
}

// A held-question click; the id lets a stale retry find its stored result
export function heldQuestionInvokeParts(
  text: string,
  questions: SaveQuestionInput[],
  toolCallId: string,
): UIMessage["parts"] {
  return [
    { type: "text", text },
    {
      type: AGENT_DIRECT_INVOKE_PART_TYPE,
      data: { toolName: "add_question", toolCallId, input: { questions } },
    },
  ];
}

// A quiz card's add: a held-question click that also saves similar questions
export function quizSaveInvokeParts(
  text: string,
  questions: SaveQuestionInput[],
  toolCallId: string,
): UIMessage["parts"] {
  return [
    { type: "text", text },
    {
      type: AGENT_DIRECT_INVOKE_PART_TYPE,
      data: { toolName: "add_question", toolCallId, input: { questions }, fromQuiz: true },
    },
  ];
}

// Fixed copy for a held-question click the server could not run as sent
export const HELD_CHOICE_FAILED_TEXT = "This choice couldn't be applied. Reply with what you'd like to do.";
export const HELD_CHOICE_STALE_TARGET_TEXT =
  "This saved question changed since the choices were shown. Reply with what to do with it.";

// Custom data part, not a FileUIPart: a file part is a standard type that
// convertToModelMessages would carry to the model in full, defeating head
// truncation. Data parts are dropped, which is why the head is injected.
export const AGENT_PASTE_PART_TYPE = "data-paste";

export type AgentPastePartData = {
  id: string;
  text: string;
  chars: number;
  truncated: boolean;
  consumed?: boolean;
};

export type AgentPastePart = {
  type: typeof AGENT_PASTE_PART_TYPE;
  id?: string;
  data: AgentPastePartData;
};

export function isAgentPastePart(part: unknown): part is AgentPastePart {
  const candidate = part as AgentPastePart | undefined;
  return (
    !!candidate &&
    candidate.type === AGENT_PASTE_PART_TYPE &&
    typeof candidate.data?.text === "string"
  );
}

export type AgentResolvedEntity = {
  id: string;
  label: string;
  created: boolean;
};

// What add_job returns to the model AND to the result card. The card composes
// its own copy from these fields — never from createJobFromNames' message,
// which is MCP-facing protocol text naming tools the chat does not expose.
export type AgentAddJobResult = {
  created: boolean;
  jobId?: string;
  duplicateOf?: { id: string; title: string; company: string };
  companyBlock?: CompanyBlock;
  resolutions: AgentResolvedEntity[];
  descriptionSource?: "pasted" | "model";
  descriptionChars?: number;
  descriptionCompleteness?: DescriptionCompleteness;
  validationError?: string;
  // The card renders validationError verbatim, so a recovery instruction
  // written at the model reaches the user as prose about itself. Set this
  // wherever the two audiences need different words; Zod's own messages name
  // the field and its values and read fine unaided, so they leave it unset.
  displayError?: string;
};

// Where a cut-off paste stopped, so the user knows what to paste next
export type AgentQuestionPasteCut = {
  readChars: number;
  totalChars: number;
  lastQuestion: string;
};

// saved and note are for the model: qwen read a held result as a save
export type AgentAddQuestionResult = {
  items: (SaveQuestionResult & { saved?: boolean; choices?: string[] })[];
  note?: string;
  paste?: AgentQuestionPasteCut;
  error?: string;
};

const QUESTION_NOTE_GROUPS: [SaveQuestionResult["status"][], string][] = [
  [["saved", "merged"], "Saved"],
  [["exists", "similar"], "Not saved yet"],
  [["skipped"], "Already in the bank, nothing written"],
  [["invalid", "failed"], "Not saved"],
];

// An exact match takes only these modes; save as new is not one of them
function existsChoices(item: SaveQuestionResult): { choices?: string[] } {
  if (item.status !== "exists") return {};
  const { canReplace } = item.existing;
  return { choices: canReplace ? ["append", "replace", "skip"] : ["append", "skip"] };
}

export function questionResultsForModel(
  items: SaveQuestionResult[],
): Pick<AgentAddQuestionResult, "items" | "note"> {
  const wrote = (item: SaveQuestionResult) => item.status === "saved" || item.status === "merged";
  // A repeat folded into an earlier item, so it shares that item's outcome
  const marked = items.map((item) => ({
    ...item,
    saved: item.status === "repeat" ? items.some((o) => o.index === item.of && wrote(o)) : wrote(item),
    ...existsChoices(item),
  }));
  if (marked.every((item) => item.saved)) return { items: marked };
  const note = QUESTION_NOTE_GROUPS
    .map(([statuses, label]) => [label, items.filter((item) => statuses.includes(item.status)).length] as const)
    .filter(([, count]) => count > 0)
    .map(([label, count]) => `${label}: ${count}.`)
    .join(" ");
  return { items: marked, note };
}

// Which rule picked the resume. Surfaced so the result card can say "your
// default resume" instead of leaving the user guessing which one was read.
export type AgentResumeSource = "named" | "page" | "default" | "only";

// What get_resume returns to the model AND to the result card. resumeText is
// the only large field; the card must never render it.
export type AgentGetResumeResult =
  | {
      status: "ok";
      resumeId: string;
      title: string;
      resumeText: string;
      chars: number;
      truncated: boolean;
      source: AgentResumeSource;
      ambiguousTitle?: boolean;
    }
  | { status: "needs_selection"; resumes: { id: string; title: string }[] }
  | { status: "no_resumes" }
  | { status: "unreadable"; title: string; reason: string };

// Which candidate get_job_details read: the job page the user has open, or the
// job an add_job in this chat resolved to.
export type AgentJobSource = "open_page" | "added_in_chat";

// Null and empty fields are left out so the result stays small. dueDate is
// absent on purpose: every write path defaults it, so it is not the posting's
// deadline. description is the only large field; the card must never render it.
export type AgentJobDetails = {
  status: "ok";
  source: AgentJobSource;
  title: string;
  company: string;
  location?: string;
  workplaceType?: string;
  jobType?: string;
  salaryRange?: string;
  jobUrl?: string;
  applicationStatus: string;
  applied: boolean;
  appliedDate?: string;
  createdAt: string;
  description?: string;
  chars?: number;
  truncated?: boolean;
  descriptionMissing?: true;
};

export type AgentJobChoice = {
  source: AgentJobSource;
  title: string;
  company: string;
};

export type AgentGetJobDetailsResult =
  | AgentJobDetails
  | { status: "needs_selection"; jobs: AgentJobChoice[] }
  | { status: "no_job"; source?: AgentJobSource }
  | { status: "unreadable"; reason: string };

export function omitHistoricalResumeText(part: UIMessage["parts"][number]): typeof part {
  if (part.type !== "tool-get_resume" || part.state !== "output-available") return part;
  const { output } = part;
  if (!output || typeof output !== "object" || !("status" in output) || output.status !== "ok" ||
      !("resumeText" in output) || typeof output.resumeText !== "string") return part;

  return { ...part, output: { ...output, resumeText: "Earlier replies may already contain the answer. Re-read this resume by title if you need another detail." } };
}

export function omitHistoricalJobDescription(part: UIMessage["parts"][number]): typeof part {
  if (part.type !== "tool-get_job_details" || part.state !== "output-available") return part;
  const { output } = part;
  if (!output || typeof output !== "object" || !("status" in output) || output.status !== "ok" ||
      !("description" in output) || typeof output.description !== "string") return part;

  return { ...part, output: { ...output, description: "Earlier replies may already contain the answer. Call get_job_details again if you need another detail from the posting." } };
}

// Transient stream part carrying a nested generation's tokens. It is never
// persisted: the finished artifact lands in the tool result, and keeping both
// would duplicate it in storage and in model context. Shared by review_resume
// and match_job — the toolCallId key is what keeps two of them apart.
export const AGENT_NESTED_STREAM_PART_TYPE = "data-nested-stream";

export type AgentNestedStreamData = { delta: string };

// Persisted, unlike the nested stream: one part per tool call holding the step
// ids reached, replaced in place by the SDK because type and id repeat.
export const AGENT_TOOL_PROGRESS_PART_TYPE = "data-tool-progress";

// labels overrides a step's registry label with resolved detail.
export type AgentToolProgressData = {
  steps: string[];
  labels?: Record<string, string>;
  resumeId?: string;
  durationSeconds?: Record<string, number>;
};

// Transient: written once when the turn deadline fires, so the client can say
// "Timed out." rather than guess why the stream ended.
export const AGENT_TURN_TIMEOUT_PART_TYPE = "data-turn-timeout";

// The demo's scripted chat offers these below a reply; no real turn writes it
export const DEMO_SUGGESTIONS_PART_TYPE = "data-demo-suggestions";

export type DemoSuggestion =
  | { kind: "prompt"; label: string }
  | { kind: "link"; label: string; href: string };

export type DemoSuggestionsData = { items: DemoSuggestion[] };

// Why a reply stopped before its output arrived; known only to the client
// (interrupted) or to the server's deadline signal (timedOut).
export type AgentReplyStop = "interrupted" | "timedOut";

// What review_resume returns to the model AND to the result card. The resume
// text is deliberately absent — follow-ups answer from `body`, not from the
// serialization.
export type AgentReviewResumeResult =
  | {
      status: "ok";
      resumeId: string;
      title: string;
      scores: ResumeScores;
      body: string;
      saved: boolean;
      saveError?: string;
    }
  | { status: "needs_selection"; resumes: { id: string; title: string }[] }
  | { status: "no_resumes" }
  | { status: "unreadable"; title: string; reason: string }
  | { status: "generation_failed"; title: string; reason: string; timedOut?: true; busy?: true };

// What match_job returns to the model AND to the result card. Neither the
// resume text nor the job description is here — follow-ups answer from `body`.
export type AgentMatchJobResult =
  | {
      status: "ok";
      jobId: string;
      jobTitle: string;
      company: string;
      resumeId: string;
      resumeTitle: string;
      scores: JobMatchScores;
      body: string;
      saved: boolean;
      saveError?: string;
    }
  | { status: "no_job" }
  | { status: "needs_selection"; resumes: { id: string; title: string }[] }
  | { status: "no_resumes" }
  | { status: "unreadable"; what: "job" | "resume"; title: string; reason: string }
  | { status: "generation_failed"; jobTitle: string; reason: string; timedOut?: true; busy?: true };

// What generate_cover_letter returns to the model AND to the result card. The
// letter body is here so a follow-up ("make it shorter") answers from it; the
// resume text and the job description are not.
export type AgentCoverLetterResult =
  | {
      status: "ok";
      jobId: string;
      jobTitle: string;
      company: string;
      resumeId: string;
      resumeTitle: string;
      body: string;
      coverLetterId?: string;
      coverLetterTitle?: string;
      saved: boolean;
      saveError?: string;
    }
  | { status: "no_job" }
  | { status: "no_description"; jobTitle: string }
  | { status: "needs_selection"; resumes: { id: string; title: string }[] }
  | { status: "no_resumes" }
  | { status: "unreadable"; what: "job" | "resume"; title: string; reason: string }
  | { status: "generation_failed"; jobTitle: string; reason: string; timedOut?: true; busy?: true };

// What start_quiz returns to the model AND to the quiz card. The questions are
// in the data-quiz part, never here, so a quiz costs the history nothing.
// stopped is set only by the browser, for a quiz the user cut short.
export type AgentQuizResult =
  | { status: "ok"; jobTitle: string; company: string; questionCount: number; requested: number; stopped?: true }
  | { status: "no_job" }
  | { status: "job_not_found" }
  | { status: "no_description"; jobId: string; jobTitle: string }
  | { status: "description_too_long"; jobId: string; jobTitle: string }
  | { status: "generation_failed"; jobTitle: string; reason: string; timedOut?: true; busy?: true };

export const AGENT_CHAT_RESUME_MAX_CHARS = 12_000;
export const AGENT_CHAT_JOB_DESCRIPTION_MAX_CHARS = 12_000;

type AgentToolKind = "read" | "write" | "workflow";
export type AgentInvalidation = "page" | "jobsList" | "questionsList";

export type AgentDataArea = (typeof AGENT_DATA_AREAS)[number];

export type AgentToolMeta = {
  reads: readonly AgentDataArea[];
  kind: AgentToolKind;
  description: string;
  runningLabel: string;
  steps: readonly { id: string; label: string }[];
  terminal: boolean;
  directInvoke?: true;
  invalidates: readonly AgentInvalidation[];
  maxResultChars?: number;
};

// add_job is terminal once it has SETTLED — written, hit a duplicate, or
// asked for approval — not merely once it has been called. A call that cannot
// write skips approval and so fails inside the same step that made it, and
// hasToolCall would end the turn on the one step the model needs to retry in,
// leaving the user a red card and no answer.
export function addJobSettled(step: {
  toolCalls?: readonly { toolName: string; invalid?: boolean }[];
  toolResults?: readonly { toolName: string; output?: unknown }[];
}): boolean {
  const call = step.toolCalls?.find((c) => c.toolName === "add_job");
  if (!call) return false;
  // A call whose input failed the tool's own schema never reaches execute:
  // the SDK marks it invalid and emits a tool-error, so it produces no
  // tool-result and would otherwise read as a pending approval below. It is
  // the same retryable failure as a validationError, one layer up.
  if (call.invalid) return false;
  const result = step.toolResults?.find((r) => r.toolName === "add_job");
  // No result yet means the call is waiting on the approval card, and nothing
  // more can happen this turn.
  if (!result) return true;
  return !(result.output as AgentAddJobResult | undefined)?.validationError;
}
