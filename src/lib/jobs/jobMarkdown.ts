import MarkdownIt from "markdown-it";

// html:false escapes any raw HTML in the input; TipTapContentViewer further
// strips unrecognized tags, so the stored/rendered description is safe.
const md = new MarkdownIt({ html: false, linkify: false, breaks: true });

/** Add-job stores this; the match API scores it, so both read the same text. */
export function renderJobMarkdown(markdown: string): string {
  return md.render(markdown);
}
