import { AGENT_CHAT_JOB_DESCRIPTION_MAX_CHARS, AGENT_CHAT_RESUME_MAX_CHARS, type AgentInvalidation, type AgentToolMeta } from "@/models/agent.model";

export const AGENT_DATA_AREAS = ["saved jobs", "tasks", "notes", "activities", "settings"] as const;

export const AGENT_TOOL_META = {
  add_job: {
    kind: "write",
    description: "Save a job application when the user asks to add, save or track a job. Call as soon as you have the company, job title and either a pasted posting or a description of what the role involves. If any are missing, ask for all three together as required. One sentence about the role is enough. Never ask the user for optional fields. The app resolves or creates the company, job title, location and source by name and detects duplicates. When the result says the job was created, it is already saved. Never ask the user to confirm it again.",
    runningLabel: "Preparing to add a job…",
    steps: [
      { id: "resolve", label: "Resolving job details…" },
      { id: "duplicate", label: "Checking for an existing job…" },
      { id: "save", label: "Saving job…" },
    ],
    terminal: true,
    reads: [],
    invalidates: [],
  },
  get_resume: {
    kind: "read",
    description: "Read the contents of one of the user's own resumes in JobSync and return it as text. Use it to answer a question about what a resume says. Optionally takes the resume's title; with no title the app uses the resume the user is currently viewing, or their default resume. Returns their resume titles instead if it cannot tell which one they mean.",
    runningLabel: "Reading your resume…",
    steps: [],
    terminal: false,
    reads: [],
    invalidates: [],
    maxResultChars: AGENT_CHAT_RESUME_MAX_CHARS,
  },
  get_job_details: {
    kind: "read",
    description: "Read the saved details of the job the user is viewing, or the job they just added in this chat: title, company, location, workplace type, job type, salary, URL, application status and the posting text. Call this for any fact about the job (salary, deadline, location, URL), even if you saw it while adding or matching the job. For how well they fit or whether to apply, use match_job; for a letter, use generate_cover_letter. If it returns two jobs, ask which one they mean, then call again with that job's source. If truncated is true, you saw only the start of the posting, so never say it lacks something.",
    runningLabel: "Reading the job…",
    steps: [],
    terminal: false,
    reads: [],
    invalidates: [],
    maxResultChars: AGENT_CHAT_JOB_DESCRIPTION_MAX_CHARS,
  },
  review_resume: {
    kind: "workflow",
    directInvoke: true,
    description: "Call when the user asks for a review, critique, feedback or score on one of their resumes. The app generates the scored review, streams it to the user and saves it. Use the returned scores and review text for follow-up questions. Without a resume title the app uses the resume the user is viewing or their default resume, and returns titles if it needs a selection.",
    runningLabel: "Reviewing your resume…",
    steps: [
      { id: "resume", label: "Loading resume…" },
      { id: "prepare", label: "Preparing resume text…" },
      { id: "generate", label: "Generating review…" },
      { id: "check", label: "Extracting scores…" },
      { id: "save", label: "Saving review…" },
    ],
    terminal: true,
    reads: [],
    invalidates: ["page"],
  },
  match_job: {
    kind: "workflow",
    directInvoke: true,
    description: "Call when the user asks how well their resume matches the job they are viewing, for a fit score, what is missing for the role, or whether to apply. The app generates the analysis, streams it to the user and saves it to the job. Use the returned match score and analysis for follow-up questions. Without a resume title the app uses the resume linked to the job or their default resume.",
    runningLabel: "Matching your resume to this job…",
    steps: [
      { id: "job", label: "Loading job…" },
      { id: "resume", label: "Loading resume…" },
      { id: "prepare", label: "Preparing resume and job text…" },
      { id: "generate", label: "Generating match…" },
      { id: "check", label: "Extracting scores…" },
      { id: "save", label: "Saving match…" },
    ],
    terminal: true,
    reads: [],
    invalidates: ["page", "jobsList"],
  },
  generate_cover_letter: {
    kind: "workflow",
    directInvoke: true,
    description: "Call when the user asks for a cover letter, a covering letter, a letter of application or a note to send with an application for the job they are viewing. The app writes the letter using one of their resumes, streams it to the user and saves it to their documents. Use the returned letter for follow-up questions. Without a resume title the app uses the resume linked to the job or their default resume.",
    runningLabel: "Writing your cover letter…",
    steps: [
      { id: "job", label: "Loading job…" },
      { id: "resume", label: "Loading resume…" },
      { id: "prepare", label: "Preparing resume and job text…" },
      { id: "generate", label: "Writing cover letter…" },
      { id: "save", label: "Saving cover letter…" },
    ],
    terminal: true,
    reads: [],
    invalidates: ["page"],
  },
  add_question: {
    kind: "write",
    description: "Saves interview questions the user asks to save, add or keep. If the user gave no answers and did not say they want none, do not call yet: list the questions and ask once whether they want to add answers to any. Otherwise call straight away, with every question they gave in one call. With more than 20, send the first 20, then the rest in another call. Give every question 1–5 tags yourself; never ask the user for them. Do not call it to generate or suggest practice questions. Questions that come back exists or similar are not saved yet, so never tell the user they were. When none of a similar question's candidates is the same question, call again at once with notSameAs, without asking. Ask about the remaining held questions in one message. For each held match, ask about the saved answer. If the user gave an answer, offer to add it as the first answer or below the existing answer, according to hasAnswer. Offer to replace the saved answer only when canReplace is true. Both actions keep the saved question wording. Offer save as new for similar matches and skip for every held question. If the user gave no answer, offer only save as new or skip. Re-call with only the held questions and the user's choices; for save as new on a similar match, set notSameAs to every candidate id of that item; an exists match cannot be saved as new. Leave out any the user skips. For an invalid result, tell the user what to change, and send that question again once they have. For a refused replace, explain the reason, ask whether to add the answer instead, and wait for their reply.",
    runningLabel: "Saving your questions…",
    steps: [
      { id: "duplicate", label: "Checking your question bank…" },
      { id: "save", label: "Saving questions…" },
    ],
    terminal: true,
    reads: [],
    invalidates: ["page", "questionsList"],
  },
  start_quiz: {
    kind: "workflow",
    directInvoke: true,
    description: "Call when the user asks to be quizzed or tested, or to practise technical questions, for a job. The app writes multiple-choice questions from the job's description and shows them in an interactive card. It takes no input: the app uses the job page that is open, or the job just added in this chat. Never write quiz questions yourself. Use the returned score and missed questions for follow-up questions. To save a question the user gives you, use add_question. For how well they fit the job, use match_job.",
    runningLabel: "Preparing your quiz…",
    steps: [
      { id: "job", label: "Loading job…" },
      { id: "generate", label: "Writing questions…" },
    ],
    terminal: true,
    reads: [],
    invalidates: [],
  },
} as const satisfies Record<string, AgentToolMeta>;

export type AgentToolName = keyof typeof AGENT_TOOL_META;
export type AgentToolStepId<Name extends AgentToolName> =
  (typeof AGENT_TOOL_META)[Name]["steps"][number]["id"];
export const AGENT_TOOL_NAMES: readonly AgentToolName[] =
  Object.keys(AGENT_TOOL_META) as AgentToolName[];

export function isAgentToolName(name: string): name is AgentToolName {
  return Object.hasOwn(AGENT_TOOL_META, name);
}

export type DirectInvokeToolName = {
  [Name in AgentToolName]: (typeof AGENT_TOOL_META)[Name] extends { directInvoke: true } ? Name : never;
}[AgentToolName];

export function isDirectInvokeTool(name: string): name is DirectInvokeToolName {
  return isAgentToolName(name) && "directInvoke" in AGENT_TOOL_META[name];
}

export const AGENT_CHAT_TERMINAL_TOOLS: readonly AgentToolName[] =
  AGENT_TOOL_NAMES.filter((name) => AGENT_TOOL_META[name].terminal);

export function toolInvalidates(name: string): readonly AgentInvalidation[] {
  return isAgentToolName(name) ? AGENT_TOOL_META[name].invalidates : [];
}
