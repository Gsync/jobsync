import React from "react";
import { Link } from "@react-pdf/renderer";
import { ProfessionalResumeDocument } from "@/components/profile/resume-pdf/ProfessionalTemplate";
import type { Resume } from "@/models/profile.model";
import type { ProfessionalStyles } from "@/components/profile/resume-pdf/styles/professional.styles";
import type { ResumeHtmlNodes } from "@/components/profile/resume-pdf/generateResumePdf";

// Every style key resolves to an empty style; only the element tree matters
const styles = new Proxy({}, { get: () => ({}) }) as ProfessionalStyles;

function linkSources(node: React.ReactNode): string[] {
  if (!React.isValidElement(node)) {
    return Array.isArray(node) ? node.flatMap(linkSources) : [];
  }
  const props = node.props as { src?: string; children?: React.ReactNode };
  const own = node.type === Link && props.src ? [props.src] : [];
  return [...own, ...React.Children.toArray(props.children).flatMap(linkSources)];
}

function renderHeader(url1: string, url2: string) {
  const resume = {
    title: "R",
    ContactInfo: { firstName: "Ada", lastName: "L", url1, url2 },
    ResumeSections: [],
  } as unknown as Resume;
  return ProfessionalResumeDocument({
    resume,
    htmlNodes: { summary: [], experiences: [] } as unknown as ResumeHtmlNodes,
    styles,
    showPageNumbers: false,
  });
}

describe("ProfessionalResumeDocument contact links", () => {
  it("links http(s) URLs only and prints the rest as text", () => {
    const doc = renderHeader("javascript:alert(1)", "https://github.com/ada");

    expect(linkSources(doc)).toEqual(["https://github.com/ada"]);
  });
});
