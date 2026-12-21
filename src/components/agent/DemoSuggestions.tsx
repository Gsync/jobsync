"use client";

import Link from "next/link";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import { useSuggestionClick } from "@/components/agent/useSuggestionClick";
import { Button } from "@/components/ui/button";
import type { DemoSuggestion } from "@/models/agent.model";

export function DemoSuggestions({ items }: { items: DemoSuggestion[] }) {
  const onSuggestionClick = useSuggestionClick();

  return (
    <Suggestions>
      {items.map((item) =>
        item.kind === "prompt" ? (
          <Suggestion key={item.label} onClick={onSuggestionClick} suggestion={item.label} />
        ) : (
          <Button asChild className="rounded-full px-4" key={item.href} size="sm" variant="outline">
            <Link href={item.href}>{item.label}</Link>
          </Button>
        ),
      )}
    </Suggestions>
  );
}
