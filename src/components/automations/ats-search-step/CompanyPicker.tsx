"use client";

import { useLayoutEffect, useRef } from "react";
import { X, Loader2, ChevronsUpDown, ExternalLink, Check } from "lucide-react";
import { getBlockedBoardTokens } from "@/actions/company.actions";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { APP_CONSTANTS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { JobBoard, LeverCompany } from "@/models/automation.model";
import { companyBoardUrl } from "@/lib/atsBoardUrl";
import { toastError, toastInfo } from "@/lib/toast";
import { PROVIDER_META } from "./types";
import { useAtsCompanySearch } from "./useAtsCompanySearch";
import { useBlockedBoards } from "./useBlockedBoards";
import { useWatchedBoards } from "./useWatchedBoards";
import { JobBoardUrlAdd } from "@/components/JobBoardUrlAdd";

interface CompanyPickerProps {
  provider: JobBoard;
  companies: LeverCompany[];
  onAdd: (company: LeverCompany) => void;
  onAddMany: (boards: LeverCompany[]) => number;
  onRemove: (token: string) => void;
}

export function CompanyPicker({
  provider,
  companies,
  onAdd,
  onAddMany,
  onRemove,
}: CompanyPickerProps) {
  const meta = PROVIDER_META[provider] ?? PROVIDER_META.greenhouse;
  const {
    query,
    results,
    totalCount,
    open,
    isSearching,
    handleQueryChange,
    handleOpen,
    handleListScroll,
  } = useAtsCompanySearch(provider);

  const atLimit = companies.length >= APP_CONSTANTS.ATS_MAX_COMPANIES;

  const { watched } = useWatchedBoards(provider, open);
  const resultTokens = new Set(results.map((r) => r.token));
  const watchedOnly = watched.filter((w) => !resultTokens.has(w.token));
  const { reasons, checking } = useBlockedBoards(provider, open ? [...watchedOnly, ...results] : []);
  const addTarget = useRef<Pick<CompanyPickerProps, "provider" | "onAdd"> | null>(null);
  useLayoutEffect(() => {
    addTarget.current = { provider, onAdd };
    return () => {
      addTarget.current = null;
    };
  }, [provider, onAdd]);

  const addAllWatched = () => {
    const skipped = onAddMany(watched.filter((board) => !Object.hasOwn(reasons, board.token)));
    if (skipped > 0) {
      toastInfo(
        `Added what fits — ${skipped} skipped at the ${APP_CONSTANTS.ATS_MAX_COMPANIES}-company limit.`,
      );
    }
  };

  const toggleCompany = (company: LeverCompany) => {
    if (companies.some((c) => c.token === company.token)) {
      onRemove(company.token);
    } else if (!checking && !Object.hasOwn(reasons, company.token)) {
      onAdd(company);
    }
  };

  const addByUrl = async (company: LeverCompany) => {
    const result = await getBlockedBoardTokens(provider, [company]).catch(() => null);
    const target = addTarget.current;
    if (target?.provider !== provider) return;
    if (!result?.success) {
      toastError(result?.message ?? "Failed to find blocked boards.");
      return;
    }
    if (Object.hasOwn(result.data, company.token)) {
      toastError(`${company.name} is on your block list: ${result.data[company.token]}`);
      return;
    }
    target.onAdd(company);
  };

  return (
    <div className="space-y-2">
      <Label className="flex items-center justify-between">
        <span>
          {meta.label} Companies{" "}
          <span className="font-normal text-muted-foreground">
            ({companies.length}/{APP_CONSTANTS.ATS_MAX_COMPANIES})
          </span>
        </span>
        {totalCount !== null && totalCount > 0 && (
          <span className="text-xs font-normal text-muted-foreground">
            {totalCount} available
          </span>
        )}
      </Label>

      <Popover open={open} onOpenChange={handleOpen} modal>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className={cn(
              "w-full justify-between font-normal text-muted-foreground",
              atLimit && "opacity-50 cursor-not-allowed",
            )}
            disabled={atLimit}
          >
            {atLimit
              ? `Max ${APP_CONSTANTS.ATS_MAX_COMPANIES} companies reached`
              : `Search companies (e.g., ${meta.searchExample})`}
            {isSearching ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ChevronsUpDown className="h-4 w-4 opacity-50" />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          aria-label="Search companies"
          className="p-0 w-(--radix-popover-trigger-width)"
          align="start"
        >
          <Command label="Search companies" shouldFilter={false}>
            <CommandInput
              placeholder="Search or browse companies..."
              value={query}
              onValueChange={handleQueryChange}
            />
            {/* Outside the group heading: cmdk marks headings aria-hidden, */}
            {/* which would hide this button from keyboard and screen readers. */}
            {watched.length > 0 && (
              <div className="flex items-center justify-between border-b px-3 py-1.5">
                <span className="text-xs text-muted-foreground">
                  {watched.length} watched on this board
                </span>
                <button
                  type="button"
                  disabled={atLimit || checking}
                  onClick={addAllWatched}
                  onKeyDown={(e) => e.stopPropagation()}
                  className="text-xs text-primary hover:underline disabled:opacity-50"
                >
                  Add all watched
                </button>
              </div>
            )}
            <CommandList onScroll={handleListScroll}>
              {isSearching && results.length === 0 && (
                <div className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Searching...
                </div>
              )}
              {!isSearching && results.length === 0 && (
                <CommandEmpty>
                  No matches. Try &quot;Add by URL&quot; below.
                </CommandEmpty>
              )}
              {watched.length > 0 && (
                <CommandGroup heading={`Watched (${watched.length})`}>
                  {watchedOnly.map((c) => {
                    const selected = companies.some(
                      (sel) => sel.token === c.token,
                    );
                    const blocked = Object.hasOwn(reasons, c.token);
                    return (
                      <CommandItem
                        key={`watched-${c.token}`}
                        value={`watched-${c.token}`}
                        disabled={!selected && (atLimit || checking || blocked)}
                        title={blocked ? reasons[c.token] : undefined}
                        className={blocked ? "data-[disabled=true]:pointer-events-auto" : undefined}
                        onSelect={() => toggleCompany(c)}
                      >
                        <Check
                          className={cn(
                            "h-4 w-4 shrink-0",
                            selected ? "opacity-100" : "opacity-0",
                          )}
                        />
                        <span>{c.name}</span>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {c.token}
                        </span>
                        {blocked && <Badge variant="secondary">Blocked</Badge>}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              )}
              <CommandGroup>
                {results.map((c) => {
                  const selected = companies.some(
                    (sel) => sel.token === c.token,
                  );
                  const blocked = Object.hasOwn(reasons, c.token);
                  return (
                    <CommandItem
                      key={c.token}
                      value={c.token}
                      disabled={!selected && (atLimit || checking || blocked)}
                      title={blocked ? reasons[c.token] : undefined}
                      className={blocked ? "data-[disabled=true]:pointer-events-auto" : undefined}
                      onSelect={() => toggleCompany(c)}
                    >
                      <Check
                        className={cn(
                          "h-4 w-4 shrink-0",
                          selected ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <span>{c.name}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {c.token}
                      </span>
                      {blocked && <Badge variant="secondary">Blocked</Badge>}
                      <a
                        href={companyBoardUrl(provider, c)}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${c.name} job board`}
                        title="Open job board"
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="ml-auto text-muted-foreground hover:text-foreground"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
              {isSearching && results.length > 0 && (
                <div className="flex items-center justify-center gap-2 p-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading more...
                </div>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {companies.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {companies.map((c) => (
            <Badge key={c.token} variant="secondary" className="gap-1">
              {c.name}
              <button type="button" onClick={() => onRemove(c.token)}>
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}

      <JobBoardUrlAdd
        provider={provider}
        placeholder={meta.urlHint}
        disabled={atLimit}
        onResolved={addByUrl}
      />
      <p className="text-sm text-muted-foreground">
        Select {meta.label} companies to monitor their job boards for new
        openings.
      </p>
    </div>
  );
}
