"use client";

import { Check, ChevronsUpDown, CirclePlus, Loader } from "lucide-react";
import { useState, useTransition, type RefCallback } from "react";
import type { ComboOption } from "./combo-box/useComboOptions";
import { canonicalizeEntityValue } from "@/lib/jobs/canonicalize";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { FormControl } from "@/components/ui/form";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { toastError } from "@/lib/toast";

interface ComboboxProps {
  options: readonly ComboOption[];
  field: {
    name: string;
    value?: string | null;
    onChange: (value: string) => void;
    onBlur: () => void;
    ref: RefCallback<HTMLButtonElement>;
    disabled?: boolean;
  };
  onCreate?: (label: string) => Promise<string>;
  stripLegalSuffix?: boolean;
  clearable?: boolean;
  freeText?: boolean;
  label?: string;
  onSearchChange?: (search: string) => void;
  // Opt out of the default fixed trigger width when the field sits in a grid
  fullWidth?: boolean;
}

function searchOptions(options: readonly ComboOption[], query: string, stripLegalSuffix: boolean) {
  if (!query) return { results: options, exact: false };

  const key = stripLegalSuffix ? canonicalizeEntityValue(query, { stripLegalSuffix }) : query;
  const matches: ComboOption[] = [];
  let exact: ComboOption | undefined;
  for (const option of options) {
    const label = canonicalizeEntityValue(option.label);
    const value = canonicalizeEntityValue(option.value);
    if (!exact && (label === query || value === key)) {
      exact = option;
    } else if (label.includes(query) || value.includes(query)) {
      matches.push(option);
    }
  }
  return { results: exact ? [exact, ...matches] : matches, exact: !!exact };
}

export function Combobox({
  options,
  field: { name, value: selected, onChange, onBlur, ref, disabled },
  onCreate,
  stripLegalSuffix = false,
  clearable,
  freeText,
  label,
  onSearchChange,
  fullWidth,
}: ComboboxProps) {
  const displayName = label ?? name;
  const [search, setSearch] = useState("");
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const text = search.trim();
  const query = canonicalizeEntityValue(text);
  const creatable = freeText || !!onCreate;
  const { results, exact } = searchOptions(options, query, stripLegalSuffix);

  function changeOpen(open: boolean) {
    setIsPopoverOpen(open);
    if (!open) {
      setSearch("");
      onBlur();
    }
  }

  function select(value: string) {
    onChange(value);
    changeOpen(false);
  }

  function create() {
    if (isPending) return;
    if (freeText) return select(text);
    if (!onCreate) return;
    startTransition(async () => {
      try {
        select(await onCreate(text));
      } catch (error) {
        toastError(error instanceof Error ? error.message : "Could not create option.");
      }
    });
  }

  return (
    <Popover open={isPopoverOpen} onOpenChange={isPending ? undefined : changeOpen} modal>
      <PopoverTrigger asChild>
        <FormControl>
          <Button
            ref={ref}
            disabled={disabled}
            onBlur={() => !isPopoverOpen && onBlur()}
            variant="outline"
            role="combobox"
            className={cn(
              "justify-between",
              fullWidth ? "w-full" : "md:w-[240px] lg:w-[280px]",
              !selected && "text-muted-foreground"
            )}
          >
            <span className="min-w-0 truncate">
              {selected
                ? (options.find((option) => option.id === selected)?.label ??
                  (freeText ? selected : "Selection unavailable"))
                : `Select ${displayName}`}
            </span>

            {isPending ? (
              <Loader className="h-4 w-4 shrink-0 spinner" />
            ) : (
              <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            )}
          </Button>
        </FormControl>
      </PopoverTrigger>
      <PopoverContent
        aria-label={`Search ${displayName}`}
        className={cn(
          "p-0",
          fullWidth
            ? "w-(--radix-popover-trigger-width)"
            : "md:w-[240px] lg:w-[280px]"
        )}
      >
        <Command label={`Search ${displayName}`} shouldFilter={false}>
          <CommandInput
            value={search}
            readOnly={isPending}
            onValueChange={(val) => {
              setSearch(val);
              onSearchChange?.(val);
            }}
            placeholder={`${creatable ? "Create or " : ""}Search ${displayName}`}
          />
          <CommandList aria-busy={isPending}>
            <CommandEmpty>No matches found.</CommandEmpty>
            <CommandGroup>
              {results.map((option) => (
                <CommandItem
                  value={option.id}
                  key={option.id}
                  disabled={isPending}
                  onSelect={() => select(option.id)}
                >
                  <Check
                    className={cn(
                      "mr-2 h-4 w-4",
                      option.id === selected ? "opacity-100" : "opacity-0"
                    )}
                  />
                  {option.label}
                </CommandItem>
              ))}
              {creatable && query && !exact && (
                <CommandItem value="create-option" disabled={isPending} onSelect={create}>
                  <CirclePlus className="mr-2 h-4 w-4 shrink-0" />
                  Create:{" "}
                  <p className="ml-1 truncate font-semibold text-primary">{text}</p>
                </CommandItem>
              )}
              {clearable && selected && !text && (
                <CommandItem value="clear-option" onSelect={() => select("")}>
                  Clear selection
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
