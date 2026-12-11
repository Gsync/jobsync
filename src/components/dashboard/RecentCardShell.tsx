import { Card, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Plus } from "lucide-react";
import Link from "next/link";

interface RecentCardShellProps {
  title: string;
  viewAllHref: string;
  footerText: string;
  addHref: string;
  addLabel: string;
  className?: string;
  children: React.ReactNode;
}

export function RecentCardShell({
  title,
  viewAllHref,
  footerText,
  addHref,
  addLabel,
  className,
  children,
}: RecentCardShellProps) {
  return (
    <Card
      className={cn(
        "@container/recent flex min-h-0 min-w-0 flex-col gap-5 overflow-hidden p-5",
        className,
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-4">
        <CardTitle className="text-lg text-green-700 dark:text-green-600">
          {title}
        </CardTitle>
        <Link
          href={viewAllHref}
          className="text-[13px] font-medium text-blue-600 hover:text-blue-500 dark:text-[#60a5fa] dark:hover:text-[#93c5fd]"
        >
          View all
        </Link>
      </div>
      {children}
      <div className="-mx-5 -mb-5 flex shrink-0 items-center justify-between gap-3 border-t px-5 py-3 text-xs text-muted-foreground">
        <span>{footerText}</span>
        <Link
          href={addHref}
          aria-label={addLabel}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-green-700 dark:border-[#334155] dark:bg-[#1e293b] dark:text-[#4ade80]"
        >
          <Plus className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </Card>
  );
}
