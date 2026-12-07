"use client";

import { useState } from "react";
import { format } from "date-fns";
import { ChevronDown, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BADGE_COLORS } from "@/lib/badge-colors";
import { cn } from "@/lib/utils";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { AgentReviewScoreCard } from "@/components/agent/AgentReviewScoreCard";
import { AgentSections } from "@/components/agent/sections/AgentSections";
import { REVIEW_SECTIONS } from "@/components/agent/sections/reviewSections";
import type { ResumeReviewData } from "@/models/ai.schemas";

interface ReviewDetailsProps {
  reviewData: ResumeReviewData | null;
}

export function ReviewDetails({ reviewData }: ReviewDetailsProps) {
  const [expanded, setExpanded] = useState(false);

  if (!reviewData) return null;

  const { body } = reviewData;

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      <div className="space-y-3">
        <AgentReviewScoreCard scores={reviewData} size={130} />
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {reviewData.reviewedAt ? (
            <span>
              Reviewed on{" "}
              {format(
                new Date(reviewData.reviewedAt),
                "MMM d, yyyy 'at' h:mm a",
              )}
            </span>
          ) : null}
          {reviewData.provider === "mcp"
            ? reviewData.model && (
                <Badge
                  variant="outline"
                  className={cn("gap-1", BADGE_COLORS.violet)}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  via {reviewData.model}
                </Badge>
              )
            : reviewData.provider
              ? `using ${reviewData.provider}${reviewData.model ? ` / ${reviewData.model}` : ""}`
              : null}
        </div>
      </div>

      <CollapsibleTrigger asChild>
        <Button variant="ghost" size="sm" className="mt-2 h-7 px-2 text-xs">
          {expanded ? "Hide full review" : "Show full review"}
          <ChevronDown
            className={`ml-1 h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
          />
        </Button>
      </CollapsibleTrigger>

      <CollapsibleContent>
        {body?.trim() && (
          <div className="mt-3">
            <AgentSections body={body} map={REVIEW_SECTIONS} />
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
