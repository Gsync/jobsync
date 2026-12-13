import "server-only";

import { parse, parseFragment, type DefaultTreeAdapterTypes as Tree } from "parse5";
import { z } from "zod";
import { APP_CONSTANTS } from "@/lib/constants";
import { AgentAddJobSchema, type AgentAddJobInput } from "@/models/agent.schema";
import { WORKPLACE_TYPES } from "@/models/job.model";
import { PostingAccessError, readPublicPage } from "./publicPage";

type Draft = Omit<AgentAddJobInput, "dueDate" | "appliedDate"> & { dueDate?: string };
export type PostingSelection = (lines: string[], signal: AbortSignal) => Promise<unknown>;

const OMIT = new Set(["script", "style", "template", "noscript", "svg", "nav", "footer", "aside", "button", "form"]);
const BLOCK = new Set(["article", "section", "main", "div", "p", "ul", "ol", "li", "br", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "blockquote"]);
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : value == null ? [] : [value];
const attr = (el: Tree.Element, key: string) => el.attrs.find(({ name }) => name === key)?.value;
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const str = (value: unknown) => typeof value === "string" ? value.trim() || undefined : undefined;

function* nodes(root: Tree.Node): Generator<Tree.Node> {
  // Keep traversal iterative: HTML and JSON-LD are untrusted and can be deeply nested.
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    yield node;
    if ("childNodes" in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]!);
    }
  }
}

function visibleText(root: Tree.Node): string {
  const chunks: string[] = [];
  const stack: (Tree.Node | "break")[] = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (node === "break") chunks.push("\n");
    else if ("value" in node) chunks.push(node.value.replace(/\s+/g, " "));
    else if ("childNodes" in node) {
      if ("tagName" in node) {
        if (OMIT.has(node.tagName) || attr(node, "hidden") !== undefined || attr(node, "aria-hidden") === "true") continue;
        if (BLOCK.has(node.tagName)) {
          chunks.push("\n");
          stack.push("break");
        }
      }
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]!);
    }
  }
  return chunks.join("").split(/\n+/).map(line => line.trim()).filter(Boolean).join("\n\n");
}

function description(value: unknown) {
  const text = str(value);
  if (!text) return;
  // Preserve line breaks if the API supplied plain text rather than markup.
  return /<\/?[a-z][^>]*>/i.test(text) ? visibleText(parseFragment(text)) : text;
}

function postings(scripts: string[]) {
  const jobs: Record<string, unknown>[] = [];
  for (const script of scripts) {
    let value: unknown;
    try { value = JSON.parse(script); } catch { continue; }
    const stack = [value];
    while (stack.length) {
      const node = stack.pop();
      const record = object(node);
      if (list(record["@type"]).some(type => typeof type === "string" && /^(?:https?:\/\/schema\.org\/)?JobPosting$/.test(type))) {
        jobs.push(record);
        if (jobs.length > 1) return jobs;
      } else if (Array.isArray(node)) {
        for (const entry of node) stack.push(entry);
      } else if (node && typeof node === "object") {
        for (const entry of Object.values(record)) stack.push(entry);
      }
    }
  }
  return jobs;
}

const employment: Record<string, string> = { FULL_TIME: "Full-time", PART_TIME: "Part-time", CONTRACTOR: "Contract" };

function deadline(value: unknown) {
  const date = str(value);
  if (!date) return;
  if (z.iso.datetime({ offset: true }).safeParse(date).success) return date;
  if (z.iso.date().safeParse(date).success) return `${date}T23:59:59Z`;
}

function structured(job: Record<string, unknown>) {
  const locations = list(job.jobLocation).map(place => {
    const address = object(object(place).address);
    return [address.addressLocality, address.addressRegion, address.addressCountry]
      .map(value => str(value) ?? str(object(value).name)).filter(Boolean).join(", ");
  }).filter(Boolean);
  const remote = job.jobLocationType === "TELECOMMUTE";
  const salary = object(job.baseSalary);
  const amount = object(salary.value);
  const number = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? String(value) : undefined;
  const min = number(amount.minValue);
  const max = number(amount.maxValue);
  const pay = number(amount.value) ?? number(salary.value) ?? (min && max ? `${min}–${max}` : min ? `From ${min}` : max ? `Up to ${max}` : undefined);
  const type = str(job.employmentType) ?? str(list(job.employmentType)[0]);
  return {
    company: str(object(job.hiringOrganization).name),
    jobTitle: str(job.title),
    jobDescription: description(job.description),
    location: [...new Set(locations)].join("; ") || (remote ? "Remote" : undefined),
    workplaceType: remote ? WORKPLACE_TYPES.REMOTE : undefined,
    jobType: type && (Object.hasOwn(employment, type) ? employment[type] : type),
    dueDate: deadline(job.validThrough),
    salaryRange: pay && [str(salary.currency), pay, str(amount.unitText)?.toLowerCase()].filter(Boolean).join(" "),
  };
}

function bambooEndpoint(url: URL) {
  if (url.protocol !== "https:" || !/^[a-z\d-]+\.bamboohr\.com$/.test(url.hostname)) return;
  const path = url.pathname.match(/^\/careers\/\d+\/?$/)?.[0];
  if (path) return `${url.origin}${path.replace(/\/$/, "")}/detail`;
}

const selection = z.object({
  company: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(200),
  start: z.int().nonnegative(),
  end: z.int().nonnegative(),
  location: z.string().trim().min(1).max(200).optional(),
});

export type PostingResult =
  | { kind: "draft"; draft: Draft; closed: boolean }
  | { kind: "multiple" | "unreadable" | "blocked" | "restricted" | "closed" };

export async function importPosting(link: string, signal: AbortSignal, select: PostingSelection): Promise<PostingResult> {
  try {
    const { url, text } = await readPublicPage(link, signal);
    const doc = parse(text);
    const scripts: string[] = [];
    let siteName: string | undefined;
    let main: Tree.Element | undefined;
    let body: Tree.Element | undefined;
    let pageTitle: string | undefined;
    for (const node of nodes(doc)) {
      if (!("tagName" in node)) continue;
      if (node.tagName === "script" && attr(node, "type")?.toLowerCase() === "application/ld+json") {
        const [first] = node.childNodes;
        if (first && "value" in first) scripts.push(first.value);
      }
      if (node.tagName === "meta" && attr(node, "property") === "og:site_name") siteName ??= str(attr(node, "content"));
      if (node.tagName === "main" || attr(node, "role") === "main") main ??= node;
      if (node.tagName === "body") body = node;
      if (node.tagName === "title") pageTitle = visibleText(node);
    }

    const source = url.hostname.replace(/^www\./i, "");
    const draft = (fields: object, closed = false, sourceName = source): PostingResult | undefined => {
      const parsed = AgentAddJobSchema.safeParse({ ...fields, source: sourceName, jobUrl: link });
      if (parsed.success && parsed.data.jobDescription &&
          parsed.data.jobDescription.length <= APP_CONSTANTS.AGENT_CHAT_PASTE_MAX_CHARS) {
        return { kind: "draft", draft: parsed.data, closed };
      }
    };

    const jobs = postings(scripts);
    if (jobs.length > 1) return { kind: "multiple" };
    if (jobs[0]) {
      const fields = structured(jobs[0]);
      const parsed = draft(fields, Boolean(fields.dueDate && Date.parse(fields.dueDate) < Date.now()));
      if (parsed) return parsed;
    }

    const endpoint = bambooEndpoint(url);
    if (endpoint) {
      try {
        const { text } = await readPublicPage(endpoint, signal, "json");
        const job = object(object(object(JSON.parse(text)).result).jobOpening);
        const location = object(job.location);
        const status = str(job.jobOpeningStatus);
        const parsed = draft({
          company: siteName,
          jobTitle: str(job.jobOpeningName),
          jobDescription: description(job.description),
          location: [str(location.city), str(location.addressCountry)].filter(Boolean).join(", ") || undefined,
        }, Boolean(status && status !== "Open"), "BambooHR");
        if (parsed) return parsed;
        if (status && status !== "Open") return { kind: "closed" };
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }

    // Model chooses evidence, not text to save. No tools, history, or account data
    // are passed into the selection call; the selected description is copied here.
    const content = visibleText(main ?? body ?? doc);
    if (content.length < 30 || content.length > 12_000) return { kind: "unreadable" };
    const lines = [pageTitle, siteName, ...content.split("\n\n")].filter((line): line is string => Boolean(line));
    const chosen = selection.safeParse(await select(lines, signal));
    if (!chosen.success) return { kind: "unreadable" };
    const { company, title, start, end, location } = chosen.data;
    const observed = (value: string) => lines.some(line => line.includes(value));
    if (!observed(company) || !observed(title) || start > end || end >= lines.length ||
        start < Number(Boolean(pageTitle)) + Number(Boolean(siteName))) return { kind: "unreadable" };
    return draft({
      company, jobTitle: title, jobDescription: lines.slice(start, end + 1).join("\n\n"),
      location: location && observed(location) ? location : undefined,
    }) ?? { kind: "unreadable" };
  } catch (error) {
    if (error instanceof PostingAccessError && error.reason !== "unavailable") return { kind: error.reason };
    return { kind: "unreadable" };
  }
}
