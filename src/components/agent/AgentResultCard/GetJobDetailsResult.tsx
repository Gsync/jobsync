"use client";

import type { AgentGetJobDetailsResult, AgentJobSource } from "@/models/agent.model";

const READ_NOTE: Record<AgentJobSource, string> = {
  open_page: "the job you're viewing",
  added_in_chat: "the job you added in this chat",
};

const CHOICE_NOTE: Record<AgentJobSource, string> = {
  open_page: "the one you're viewing",
  added_in_chat: "the one you added in this chat",
};

// Plain text, not a picker: the model asks which job and the user types it.
// The posting text is never rendered, for the same reason as GetResumeResult.
export function GetJobDetailsResult({ output }: { output: AgentGetJobDetailsResult }) {
  if (output.status === "no_job") {
    return <p className="text-sm">No job to read. Open the job&apos;s page, then ask again.</p>;
  }

  if (output.status === "unreadable") {
    return <p className="text-sm">Couldn&apos;t read the job — {output.reason}</p>;
  }

  if (output.status === "needs_selection") {
    return (
      <div className="text-sm">
        <p>Which job?</p>
        <ul className="mt-1 list-disc pl-5">
          {output.jobs.map((job) => (
            <li key={job.source}>
              <strong>{job.title}</strong> at {job.company} ({CHOICE_NOTE[job.source]})
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="text-sm">
      <p>
        Read <strong>{output.title}</strong> at {output.company} ({READ_NOTE[output.source]}).
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {output.descriptionMissing
          ? "No job description saved"
          : `${(output.chars ?? 0).toLocaleString()} characters${output.truncated ? " · truncated" : ""}`}
      </p>
    </div>
  );
}
