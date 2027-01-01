// AI text shows as typed: markdown would turn "# comment" into a heading
export function InlineCode({ text }: { text: string }) {
  return (
    <span className="whitespace-pre-wrap break-words">
      {text.split(/(`[^`]+`)/).map((part, i) =>
        i % 2 ? (
          <code key={i} className="rounded-sm bg-muted px-1 font-mono text-[0.9em]">{part.slice(1, -1)}</code>
        ) : (
          part
        ),
      )}
    </span>
  );
}
