import { fireEvent, render, screen } from "@testing-library/react";
import { defineSection } from "@/components/agent/sections/sectionEntry";
import { AgentSections } from "@/components/agent/sections/AgentSections";
import { MATCH_SECTIONS } from "@/components/agent/sections/matchSections";
import { REVIEW_SECTIONS } from "@/components/agent/sections/reviewSections";
import { loadFixtures } from "../../../../unit/lib/agent/sections/fixtures";

vi.mock("@/components/TipTapContentViewer", () => ({
  TipTapContentViewer: ({ content }: { content: string }) => (
    <div data-testid="tiptap-content" dangerouslySetInnerHTML={{ __html: content }} />
  ),
}));

beforeEach(() => localStorage.clear());

describe("AgentSections", () => {
  const flaky = [
    defineSection({
      id: "kw",
      headings: ["Keywords"],
      parse: ({ markdown }: { markdown: string }) =>
        markdown.endsWith("!") ? { markdown } : null,
      Render: ({ value }: { value: { markdown: string } }) => (
        <p data-testid="kw">{value.markdown}</p>
      ),
    }),
  ];

  it("keeps a matched section rendered while live when a partial line fails to parse", () => {
    const { rerender } = render(<AgentSections body={"## Keywords\ndone!"} map={flaky} live />);
    expect(screen.getByTestId("kw")).toHaveTextContent("done!");
    const node = screen.getByTestId("kw");
    rerender(<AgentSections body={"## Keywords\ndone! and mo"} map={flaky} live />);
    expect(screen.getByTestId("kw")).toBe(node);
  });

  it("uses the fresh parse once the stream is over", () => {
    const { rerender } = render(<AgentSections body={"## Keywords\ndone!"} map={flaky} live />);
    rerender(<AgentSections body={"## Keywords\ndone! and mo"} map={flaky} />);
    expect(screen.queryByTestId("kw")).not.toBeInTheDocument();
    expect(screen.getByText("Keywords")).toBeInTheDocument();
  });

  it("renders unknown headings and their bodies plain without an icon", () => {
    const { container } = render(<AgentSections body={"## Odd\nhello"} map={REVIEW_SECTIONS} />);
    const section = container.querySelector('[data-section="plain"]');
    expect(section).toContainElement(screen.getByText("Odd"));
    expect(section).toContainElement(screen.getByText("hello"));
    expect(section?.querySelector("svg")).toBeNull();
  });

  it("draws Grammar & Spelling Current/Suggested bullets as a before/after pair", () => {
    const body = '## Grammar & Spelling\n- Current: "realised $85M"\n- Suggested: "realized $85M"';
    const { container } = render(<AgentSections body={body} map={REVIEW_SECTIONS} />);
    const section = container.querySelector('[data-section="grammar"]');
    expect(section).toContainElement(screen.getByText("realised $85M"));
    expect(section).toContainElement(screen.getByRole("img", { name: "Replace with" }));
  });

  it("strikes only the bolded words of a grammar correction", () => {
    const body = '## Grammar & Spelling\n- "strategy for **organisations** scaling" → "organizations"';
    render(<AgentSections body={body} map={REVIEW_SECTIONS} />);
    expect(screen.getByText("organisations")).toHaveClass("line-through");
    expect(screen.getByText(/strategy for/)).not.toHaveClass("line-through");
    expect(screen.queryByText(/\*\*/)).toBeNull();
  });

  it("renders the whole body plain when there are no headings", () => {
    const { container } = render(<AgentSections body={"hello\n\nworld"} map={REVIEW_SECTIONS} />);
    const section = container.querySelector('[data-section="plain"]');
    expect(section).toContainElement(screen.getByText("hello"));
    expect(section).toContainElement(screen.getByText("world"));
  });

  it("renders review keyword chips in their group colours", () => {
    render(
      <AgentSections
        body={"## Keywords\n**Present:** React\n**Missing:** Playwright\n**Overused:** synergy"}
        map={REVIEW_SECTIONS}
      />,
    );
    expect(screen.getByText("React").closest('[class*="emerald"]')).toBeInTheDocument();
    expect(screen.getByText("Playwright").closest('[class*="red"]')).toBeInTheDocument();
    expect(screen.getByText("synergy").closest('[class*="amber"]')).toBeInTheDocument();
  });

  it("keeps a markdown link in a chip as text", () => {
    const { container } = render(
      <AgentSections body={"## Keywords\n**Missing:** [x](http://e.x)"} map={REVIEW_SECTIONS} />,
    );
    expect(screen.getByText(/http:\/\/e\.x/)).toBeInTheDocument();
    expect(container.querySelector("a")).toBeNull();
  });

  it("starts folded and opens on click", () => {
    render(
      <AgentSections body={"## Section Feedback\nSummary is generic."} map={REVIEW_SECTIONS} />,
    );
    const trigger = screen.getByRole("button", { name: "Section Feedback" });
    expect(screen.queryByText("Summary is generic.")).not.toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.getByText("Summary is generic.")).toBeInTheDocument();
  });

  it("shows Writing… only on the last folded section while live", () => {
    const body = "## ATS Compatibility\nNo tab";
    const { rerender } = render(<AgentSections body={body} map={REVIEW_SECTIONS} live />);
    expect(screen.getByText("Writing…")).toBeInTheDocument();

    rerender(<AgentSections body={body} map={REVIEW_SECTIONS} live={false} />);
    expect(screen.queryByText("Writing…")).not.toBeInTheDocument();

    rerender(
      <AgentSections body={`${body}\n\n## Grammar & Spelling\n"a" → "b"`} map={REVIEW_SECTIONS} live />,
    );
    expect(screen.queryByText("Writing…")).not.toBeInTheDocument();
  });

  it("mutes None but keeps a red callout when deal breakers are qualified", () => {
    const { container, rerender } = render(
      <AgentSections body={"## Deal Breakers\nNone."} map={MATCH_SECTIONS} />,
    );
    expect(screen.getByText("None.").closest(".text-muted-foreground")).toBeInTheDocument();
    expect(container.querySelector('[data-tone="missing"]')).toBeNull();
    rerender(<AgentSections body={"## Deal Breakers\nNone, except a clearance"} map={MATCH_SECTIONS} />);
    expect(container.querySelector('[data-tone="missing"]')).toHaveTextContent("None, except a clearance");
  });

  it("draws an empty Bonus group with a muted None", () => {
    render(<AgentSections body={"## Skills\n**Bonus:** None"} map={MATCH_SECTIONS} />);
    expect(screen.getByText("Bonus")).toBeInTheDocument();
    expect(screen.getByText("None")).toHaveClass("text-muted-foreground");
    expect(screen.getByText("None")).not.toHaveClass("rounded-full");
  });

  it("renders top improvements as numbered cards with a diff row", () => {
    const body = '## Top Improvements\n1. **Vague claim** — "Improved performance" → "Cut LCP to 1.8s"\n2. Replace "Responsible for" with a verb.';
    render(<AgentSections body={body} map={REVIEW_SECTIONS} />);
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("Vague claim")).toBeInTheDocument();
    expect(screen.getByText("Improved performance")).toHaveClass("line-through");
    expect(screen.getByText("Cut LCP to 1.8s")).toBeInTheDocument();
  });

  it.each([
    ...loadFixtures("review").map((fixture) => ({ ...fixture, map: REVIEW_SECTIONS })),
    ...loadFixtures("match").map((fixture) => ({ ...fixture, map: MATCH_SECTIONS })),
  ])("renders $name with visible content", ({ body, map }) => {
    const { container } = render(<AgentSections body={body} map={map} />);
    expect(container.textContent?.trim()).toBeTruthy();
  });
});
