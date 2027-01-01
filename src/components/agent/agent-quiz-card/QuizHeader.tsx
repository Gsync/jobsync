import Link from "next/link";
import { CodeXmlIcon } from "lucide-react";
import type { QuizPartData, QuizQuestion } from "@/models/quiz.model";

export function QuizHeader({ job, question }: { job: QuizPartData["job"]; question?: QuizQuestion }) {
  return (
    <div className="flex items-start gap-2">
      <CodeXmlIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
      <div className="min-w-0">
        <p className="font-semibold">Technical interview quiz</p>
        <p className="break-words text-xs text-muted-foreground">
          <Link href={`/dashboard/myjobs/${job.id}`} className="underline hover:text-foreground">
            {job.title}
          </Link>
          {` · ${job.company}`}
          {question && ` · ${question.topic} · ${question.difficulty}`}
        </p>
      </div>
    </div>
  );
}
