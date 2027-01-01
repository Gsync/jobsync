import { generateId, isToolUIPart, type UIMessage, type UIMessageStreamWriter } from "ai";
import { getDemoAiTargets, type DemoAiTargets } from "@/actions/demo.actions";
import { getJobDetails } from "@/actions/job.actions";
import { getDefaultResumeId, getResumeById } from "@/actions/profile.actions";
import {
  AGENT_TOOL_META, isDirectInvokeTool, type DirectInvokeToolName,
} from "@/lib/agent/registry";
import { resumeStepLabel, toolStepReporter } from "@/lib/agent/steps/progress";
import { AGENT_SUGGESTIONS } from "@/lib/agent/suggestions";
import { isAnalyzedMatch, parseMatchData } from "@/lib/ai/jobMatch/matchResult";
import { htmlToParagraphText } from "@/lib/ai/tools/text-processing";
import { DEMO_READ_ONLY_MESSAGE } from "@/lib/demo/mode";
import {
  AGENT_DIRECT_INVOKE_PART_TYPE, AGENT_NESTED_STREAM_PART_TYPE, DEMO_SUGGESTIONS_PART_TYPE, isAgentPastePart,
  type AgentAddJobResult, type AgentAddQuestionResult, type AgentCoverLetterResult,
  type AgentMatchJobResult, type AgentQuizResult, type AgentResumeSource, type AgentReviewResumeResult,
  type DemoSuggestion, type DemoSuggestionsData, type PageContext,
} from "@/models/agent.model";
import type { ResumeReviewData } from "@/models/ai.schemas";
import type { JobResponse } from "@/models/job.model";
import type { Resume } from "@/models/profile.model";
import { QUIZ_PART_TYPE, type QuizPartData } from "@/models/quiz.model";
import { DEMO_QUIZ_JOB_URL, DEMO_QUIZ_QUESTIONS } from "./quiz";
import { SAMPLE_JOB_INPUT, SAMPLE_POSTING, SAMPLE_QUESTION } from "./samples";

export type Stage = {
  writer: UIMessageStreamWriter;
  pageContext: PageContext;
  // Waits that many ticks, and throws once the visitor presses Stop
  pause: (ticks: number) => Promise<void>;
};

const STEP_TICKS = 25;
const WORDS_PER_TICK = /(?:\S+\s*){1,3}/g;
// The card prints this after "Could not add the job —"
const NOT_SAVED_CLAUSE = "changes aren't saved in the demo.";

function wordGroups(text: string): string[] {
  return text.match(WORDS_PER_TICK) ?? [];
}

async function say({ writer, pause }: Stage, text: string) {
  const id = generateId();
  writer.write({ type: "text-start", id });
  for (const delta of wordGroups(text)) {
    writer.write({ type: "text-delta", id, delta });
    await pause(1);
  }
  writer.write({ type: "text-end", id });
}

async function suggest(stage: Stage, text: string, items: DemoSuggestion[]) {
  stage.writer.write({ type: "start" });
  await say(stage, text);
  if (items.length > 0) {
    stage.writer.write({ type: DEMO_SUGGESTIONS_PART_TYPE, data: { items } satisfies DemoSuggestionsData });
  }
  stage.writer.write({ type: "finish", finishReason: "stop" });
}

async function suggestSaved(stage: Stage, text: string, kind: keyof DemoAiTargets) {
  const targets = await getDemoAiTargets();
  if (!targets.success) throw new Error(targets.message);
  const target = targets.data[kind];
  const page = kind === "review" ? "profile/resume" : "myjobs";
  await suggest(stage, text, target
    ? [{ kind: "link", label: target.label, href: `/dashboard/${page}/${target.id}` }]
    : []);
}

type Playback<Output> = {
  resume: { id: string; title: string };
  source: AgentResumeSource;
  pageNote: string;
  text: string;
  output: Output;
};

// The registry lists each tool's steps in the order the real tool reports them
async function playTool<Output>(
  { writer, pause }: Stage,
  toolName: DirectInvokeToolName,
  { resume, source, pageNote, text, output }: Playback<Output>,
) {
  const toolCallId = generateId();
  writer.write({ type: "start" });
  writer.write({ type: "tool-input-available", toolCallId, toolName, input: {} });
  const report = toolStepReporter(toolName, writer, toolCallId);
  for (const { id } of AGENT_TOOL_META[toolName].steps) {
    if (id === "prepare") {
      report(id, { resume: resumeStepLabel({ resume, source }, pageNote) }, resume.id);
    } else {
      report(id);
    }
    await pause(STEP_TICKS);
    if (id !== "generate") continue;
    for (const delta of wordGroups(text)) {
      writer.write({ type: AGENT_NESTED_STREAM_PART_TYPE, id: toolCallId, data: { delta }, transient: true });
      await pause(1);
    }
  }
  report.finish();
  writer.write({ type: "tool-output-available", toolCallId, output });
  writer.write({ type: "finish", finishReason: "stop" });
}

async function openJob({ pageContext }: Stage): Promise<JobResponse | null> {
  if (!pageContext.jobId) return null;
  const result = await getJobDetails(pageContext.jobId);
  if (!result?.success) throw new Error(result?.message);
  return result.job;
}

async function openResume({ pageContext }: Stage): Promise<(Resume & { reviewData?: string | null }) | null> {
  const id = pageContext.resumeId ?? (await getDefaultResumeId());
  if (!id) return null;
  const result = await getResumeById(id);
  if (!result?.success) throw new Error(result?.message);
  return result.data;
}

async function reviewResume(stage: Stage) {
  const resume = await openResume(stage);
  if (!resume?.id || !resume.reviewData) {
    const subject = resume ? `the resume "${resume.title}"` : "this resume";
    return suggestSaved(stage, `This demo has no saved review for ${subject}, so try one that has it:`, "review");
  }
  const { overall, impact, clarity, atsCompatibility, body } = JSON.parse(resume.reviewData) as ResumeReviewData;
  await playTool<AgentReviewResumeResult>(stage, "review_resume", {
    resume: { id: resume.id, title: resume.title },
    source: stage.pageContext.resumeId ? "page" : "default",
    pageNote: "the one you're viewing",
    text: `SCORES: overall=${overall} impact=${impact} clarity=${clarity} ats=${atsCompatibility}\n\n${body}`,
    output: {
      status: "ok",
      resumeId: resume.id,
      title: resume.title,
      scores: { overall, impact, clarity, atsCompatibility },
      body,
      saved: true,
    },
  });
}

const NO_JOB_OPEN = "The assistant works on the job you have open, so open this one first:";

function noSavedJobResult(job: JobResponse | null, what: string): string {
  if (!job) return NO_JOB_OPEN;
  return `This demo has no saved ${what} for ${job.JobTitle.label} at ${job.Company.label}, so try one that has it:`;
}

function jobFields(job: JobResponse) {
  return { jobId: job.id, jobTitle: job.JobTitle.label, company: job.Company.label };
}

async function matchJob(stage: Stage) {
  const job = await openJob(stage);
  const match = isAnalyzedMatch(job?.matchData) ? parseMatchData(job?.matchData) : null;
  if (!job || !match?.resumeId || !match.resumeTitle) {
    return suggestSaved(stage, noSavedJobResult(job, "match"), "match");
  }
  const { matchScore, recommendation, body, resumeId, resumeTitle } = match;
  await playTool<AgentMatchJobResult>(stage, "match_job", {
    resume: { id: resumeId, title: resumeTitle },
    // A discovered job has no linked resume, so its step carries no note
    source: job.resumeId === resumeId ? "page" : "named",
    pageNote: "linked to this job",
    text: `SCORES: match=${matchScore} recommendation=${recommendation.split(" ")[0]}\n\n${body}`,
    output: {
      status: "ok", ...jobFields(job), resumeId, resumeTitle,
      scores: { matchScore, recommendation }, body, saved: true,
    },
  });
}

async function generateCoverLetter(stage: Stage) {
  const job = await openJob(stage);
  if (!job?.CoverLetter?.id || !job.Resume?.id) {
    return suggestSaved(stage, noSavedJobResult(job, "cover letter"), "coverLetter");
  }
  const { CoverLetter: letter, Resume: resume } = job;
  // Saved as HTML, while the real tool returns the letter it wrote as markdown
  const body = htmlToParagraphText(letter.content);
  await playTool<AgentCoverLetterResult>(stage, "generate_cover_letter", {
    resume: { id: resume.id!, title: resume.title },
    source: "page",
    pageNote: "linked to this job",
    text: body,
    output: {
      status: "ok", ...jobFields(job), resumeId: resume.id!, resumeTitle: resume.title,
      body, coverLetterId: letter.id, coverLetterTitle: letter.title, saved: true,
    },
  });
}

async function startQuiz(stage: Stage) {
  const { writer, pause } = stage;
  const job = await openJob(stage);
  if (job?.jobUrl !== DEMO_QUIZ_JOB_URL) {
    return suggestSaved(stage, noSavedJobResult(job, "quiz"), "quiz");
  }
  const { jobId, jobTitle, company } = jobFields(job);
  const target = DEMO_QUIZ_QUESTIONS.length;
  const toolCallId = generateId();
  const publish = (count: number) => writer.write({
    type: QUIZ_PART_TYPE,
    id: toolCallId,
    data: {
      job: { id: jobId, title: jobTitle, company },
      target,
      questions: DEMO_QUIZ_QUESTIONS.slice(0, count),
    } satisfies QuizPartData,
  });

  writer.write({ type: "start" });
  writer.write({ type: "tool-input-available", toolCallId, toolName: "start_quiz", input: {} });
  const report = toolStepReporter("start_quiz", writer, toolCallId);
  report("job");
  await pause(STEP_TICKS);
  publish(0);
  report("generate");
  for (let count = 1; count <= target; count++) {
    await pause(STEP_TICKS);
    publish(count);
  }
  report.finish();
  const output: AgentQuizResult = { status: "ok", jobTitle, company, questionCount: target, requested: target };
  writer.write({ type: "tool-output-available", toolCallId, output });
  writer.write({ type: "finish", finishReason: "stop" });
}

// Typed by the registry, so a new button-run tool fails here until it has a script
const TOOL_SCRIPTS: Record<DirectInvokeToolName, (stage: Stage) => Promise<void>> = {
  review_resume: reviewResume,
  match_job: matchJob,
  generate_cover_letter: generateCoverLetter,
  start_quiz: startQuiz,
};

async function addJob({ writer, pause }: Stage) {
  const toolCallId = generateId();
  await pause(STEP_TICKS);
  writer.write({ type: "start" });
  writer.write({ type: "tool-input-available", toolCallId, toolName: "add_job", input: SAMPLE_JOB_INPUT });
  writer.write({ type: "tool-approval-request", approvalId: generateId(), toolCallId });
  writer.write({ type: "finish", finishReason: "tool-calls" });
}

async function answerApproval(
  { writer, pause }: Stage,
  { toolCallId, approved }: { toolCallId: string; approved: boolean },
) {
  await pause(STEP_TICKS);
  if (approved) {
    const output: AgentAddJobResult = {
      created: false, resolutions: [], validationError: NOT_SAVED_CLAUSE, displayError: NOT_SAVED_CLAUSE,
    };
    writer.write({ type: "tool-output-available", toolCallId, output });
  } else {
    writer.write({ type: "tool-output-denied", toolCallId });
  }
  writer.write({ type: "finish", finishReason: "stop" });
}

async function refuseQuestions({ writer, pause }: Stage, { toolCallId, input }: { toolCallId: string; input: unknown }) {
  const output: AgentAddQuestionResult = { items: [], error: DEMO_READ_ONLY_MESSAGE };
  await pause(STEP_TICKS);
  writer.write({ type: "start" });
  writer.write({ type: "tool-input-available", toolCallId, toolName: "add_question", input });
  await pause(STEP_TICKS);
  writer.write({ type: "tool-output-available", toolCallId, output });
}

async function addMissedQuestions(stage: Stage, click: QuizAddClick) {
  await refuseQuestions(stage, click);
  stage.writer.write({ type: "finish", finishReason: "stop" });
}

async function addQuestion(stage: Stage) {
  const { writer } = stage;
  await refuseQuestions(stage, { toolCallId: generateId(), input: { questions: [SAMPLE_QUESTION] } });
  await say(stage, "In your own JobSync, this question would now be in your question bank, with its tags.");
  writer.write({ type: "finish", finishReason: "stop" });
}

function answeredApproval(message: UIMessage) {
  const part = message.parts.findLast((p) => isToolUIPart(p) && p.state === "approval-responded");
  if (!part || !isToolUIPart(part) || part.state !== "approval-responded") return;
  return { toolCallId: part.toolCallId, approved: part.approval.approved };
}

type QuizAddClick = { toolName: "add_question"; fromQuiz: true; toolCallId: string; input: unknown };
type ButtonClick = QuizAddClick | { toolName: string; fromQuiz?: undefined };

function buttonClick(message: UIMessage): ButtonClick | undefined {
  const part = message.parts.find((p) => p.type === AGENT_DIRECT_INVOKE_PART_TYPE);
  return (part as { data: ButtonClick } | undefined)?.data;
}

export async function playScript(stage: Stage, message: UIMessage) {
  const approval = answeredApproval(message);
  if (approval) return answerApproval(stage, approval);
  const click = buttonClick(message);
  if (click && isDirectInvokeTool(click.toolName)) return TOOL_SCRIPTS[click.toolName](stage);
  if (click?.fromQuiz) return addMissedQuestions(stage, click);
  if (message.parts.some((p) => isAgentPastePart(p) && p.data.text === SAMPLE_POSTING)) return addJob(stage);
  if (message.parts.some((p) => p.type === "text" && p.text === SAMPLE_QUESTION.question)) return addQuestion(stage);
  return suggest(
    stage,
    "This demo plays prepared answers only. Try one of these:",
    AGENT_SUGGESTIONS.map((label) => ({ kind: "prompt", label })),
  );
}
