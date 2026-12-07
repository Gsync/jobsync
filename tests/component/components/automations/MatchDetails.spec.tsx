import React from "react";
import { render, screen } from "@testing-library/react";
import { MatchDetails } from "@/components/automations/MatchDetails";
import type { JobMatchData, JobMatchScores } from "@/models/ai.schemas";

vi.mock("@/components/TipTapContentViewer", () => ({
  TipTapContentViewer: ({ content }: { content: string }) => (
    <div data-testid="tiptap-content" dangerouslySetInnerHTML={{ __html: content }} />
  ),
}));

const scores: JobMatchScores = {
  matchScore: 85,
  recommendation: "strong match",
};

describe("MatchDetails", () => {
  it("renders the summary as a callout", () => {
    const { container } = render(
      <MatchDetails matchData={{ ...scores, body: "## Summary\nGood fit." }} />,
    );

    expect(container.querySelector('[data-section="summary"]')).toHaveTextContent(
      "Good fit.",
    );
  });

  it("keeps the legacy summary fallback", () => {
    const legacyMatch = { ...scores, summary: "Old" } as JobMatchData & {
      summary: string;
    };
    render(<MatchDetails matchData={legacyMatch} />);

    expect(screen.getByText("Old")).toBeInTheDocument();
    expect(screen.getByText(/saved before the latest update/)).toBeInTheDocument();
  });

  it("a markdown link in the body shows its URL as text", () => {
    render(
      <MatchDetails
        matchData={{ ...scores, body: "## Summary\nSee [x](http://evil.example/p)." }}
      />,
    );

    expect(screen.getByText(/http:\/\/evil\.example\/p/)).toBeInTheDocument();
  });
});
