export function DemoBanner() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-center">
      <p>You&apos;re viewing a live demo. Changes aren&apos;t saved, so please don&apos;t enter real personal information.</p>
      <a
        href="https://github.com/Gsync/jobsync"
        target="_blank"
        rel="noopener noreferrer"
        className="shrink-0 font-medium underline underline-offset-4"
      >
        View on GitHub
      </a>
    </div>
  );
}
