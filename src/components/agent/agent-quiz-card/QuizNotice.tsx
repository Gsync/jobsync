import Link from "next/link";
import type { AgentQuizResult } from "@/models/agent.model";

function JobLink({ id, title }: { id: string; title: string }) {
  return (
    <Link href={`/dashboard/myjobs/${id}`} className="font-medium underline">
      {title}
    </Link>
  );
}

function message(output: AgentQuizResult) {
  switch (output.status) {
    case "no_job":
      return "Open the job you want to be quizzed on first. The questions come from its description.";
    case "job_not_found":
      return "I couldn't find that job. It may have been deleted. Open another job to be quizzed on it.";
    case "no_description":
      return (
        <>
          <JobLink id={output.jobId} title={output.jobTitle} /> has too little description for a quiz. Add the
          full posting to the job.
        </>
      );
    case "description_too_long":
      return (
        <>
          The description of <JobLink id={output.jobId} title={output.jobTitle} /> is too long for a quiz.
          Shorten it to 50,000 characters or fewer.
        </>
      );
    case "generation_failed":
      return `Couldn't write a quiz${output.jobTitle && ` for ${output.jobTitle}`}. ${output.reason}`;
    default:
      return "This quiz is no longer available. Ask for a new one.";
  }
}

// What a quiz with no question to show says instead
export function QuizNotice({ output }: { output: AgentQuizResult }) {
  return <p className="text-sm">{message(output)}</p>;
}
