"use client";

import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import { useAgentChat } from "@/components/agent/AgentChatProvider";
import { useSuggestionClick } from "@/components/agent/useSuggestionClick";
import { useDemoMode } from "@/context/DemoContext";
import { AGENT_SUGGESTIONS } from "@/lib/agent/suggestions";

export function AgentChatEmptyState() {
  const { preflight } = useAgentChat();
  const onSuggestionClick = useSuggestionClick();
  const demoMode = useDemoMode();

  return (
    <div className="flex flex-1 flex-col justify-end gap-4 p-4">
      {/* Stated up front rather than left to the model to confess: a local 8B
          asked what it can do will happily invent capabilities. */}
      <p className="text-sm text-muted-foreground">
        {demoMode ? (
          <>
            This demo plays prepared answers, using the demo&apos;s own resumes
            and jobs. Pick a suggestion to see how the assistant works.
          </>
        ) : (
          <>
            I can add a job to your tracker — paste a posting or type the details,
            and I&apos;ll show you what I extracted before anything is saved. I can
            also read and review your resumes, and while you&apos;re looking at a
            job I can score how well one of them matches it, write you a cover
            letter or give you a technical quiz on it. I can also save interview
            questions, and your answers, to your question bank. I can&apos;t search
            your existing jobs or read your tasks yet.
          </>
        )}
      </p>

      <Suggestions>
        {AGENT_SUGGESTIONS.map((example) => (
          <Suggestion
            disabled={!preflight.ok}
            key={example}
            onClick={onSuggestionClick}
            suggestion={example}
          />
        ))}
      </Suggestions>
    </div>
  );
}
