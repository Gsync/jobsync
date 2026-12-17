"use client";
import { useState, useTransition } from "react";
import { X, ChevronsUpDown, CirclePlus, Loader } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tag } from "@/models/job.model";
import { createTag } from "@/actions/tag.actions";
import { toastError } from "@/lib/toast";
import { canonicalizeEntityValue } from "@/lib/jobs/canonicalize";
import { cn } from "@/lib/utils";
import { APP_CONSTANTS } from "@/lib/constants";

interface TagInputProps {
  availableTags: Tag[];
  selectedTagIds: string[];
  onChange: (ids: string[]) => void;
  max?: number;
  placeholder?: string;
  noun?: string;
  onTagCreated?: (tag: Tag) => void;
}

export function TagInput({
  availableTags,
  selectedTagIds,
  onChange,
  max = APP_CONSTANTS.MAX_JOB_TAGS,
  placeholder = "Search or add a skill...",
  noun = "skills",
  onTagCreated,
}: TagInputProps) {
  const [open, setOpen] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [localTags, setLocalTags] = useState<Tag[]>(availableTags);
  const [isPending, startTransition] = useTransition();

  // availableTags can load after mount (e.g. fetched once the dialog opens).
  // Merge new tags into the local pool so chips and options reflect the prop,
  // while preserving tags created locally during this session.
  const [prevAvailableTags, setPrevAvailableTags] = useState(availableTags);
  if (availableTags !== prevAvailableTags) {
    setPrevAvailableTags(availableTags);
    setLocalTags((prev) => {
      const ids = new Set(prev.map((t) => t.id));
      const merged = [...prev];
      for (const t of availableTags) {
        if (!ids.has(t.id)) merged.push(t);
      }
      return merged;
    });
  }

  // Map over the ids, not the pool: the pool arrives sorted by label, so
  // filtering it would render chips alphabetically instead of in the order the
  // user picked them — the order callers persist and render.
  const tagsById = new Map(localTags.map((t) => [t.id, t]));
  const selectedTags = selectedTagIds
    .map((id) => tagsById.get(id))
    .filter((t): t is Tag => !!t);
  const isMaxReached = selectedTagIds.length >= max;

  const query = canonicalizeEntityValue(inputValue);
  const filteredOptions = localTags.filter(
    (t) =>
      !selectedTagIds.includes(t.id) &&
      (t.value.includes(query) || canonicalizeEntityValue(t.label).includes(query)),
  );
  const exactMatch = localTags.find(
    (t) => t.value === query || canonicalizeEntityValue(t.label) === query,
  );
  const alreadySelected = exactMatch && selectedTagIds.includes(exactMatch.id);

  const addTagById = (id: string) => {
    if (selectedTagIds.length >= max) return;
    onChange([...selectedTagIds, id]);
  };

  const removeTagById = (id: string) => {
    onChange(selectedTagIds.filter((tid) => tid !== id));
  };

  const handleCreate = () => {
    const label = inputValue.trim();
    if (!label || isMaxReached || isPending) return;

    startTransition(async () => {
      const result = await createTag(label);
      if (!result?.success) {
        toastError(result?.message ?? "Failed to create skill tag.");
        return;
      }
      const newTag: Tag = result.data;
      // Add to local pool if not already there
      setLocalTags((prev) =>
        prev.some((t) => t.id === newTag.id) ? prev : [...prev, newTag],
      );
      addTagById(newTag.id);
      onTagCreated?.(newTag);
      setInputValue("");
      setOpen(false);
    });
  };

  const handleSelect = (tagId: string) => {
    addTagById(tagId);
    setInputValue("");
    setOpen(false);
  };

  return (
    <div className="flex flex-col gap-2">
      <Popover open={open} onOpenChange={isPending ? undefined : setOpen} modal>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-label={placeholder}
            aria-expanded={open}
            className={cn(
              "w-full justify-between font-normal",
              isMaxReached && "opacity-50 cursor-not-allowed",
            )}
            disabled={isMaxReached}
            type="button"
          >
            {isMaxReached ? `Max ${max} ${noun} reached` : placeholder}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent aria-label={`Search ${noun}`} className="w-full p-0" align="start">
          <Command label={`Search ${noun}`} shouldFilter={false}>
            <CommandInput
              placeholder="Type a skill..."
              value={inputValue}
              readOnly={isPending}
              onValueChange={setInputValue}
            />
            <CommandList aria-busy={isPending}>
              <CommandEmpty>
                {alreadySelected ? "Already selected." : `No ${noun} found.`}
              </CommandEmpty>
              {filteredOptions.length > 0 && (
                <CommandGroup>
                  {filteredOptions.map((tag) => (
                    <CommandItem
                      key={tag.id}
                      disabled={isPending}
                      onSelect={() => handleSelect(tag.id)}
                    >
                      {tag.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {query && !exactMatch && (
                <CommandGroup>
                  <CommandItem
                    onSelect={handleCreate}
                    disabled={isPending || isMaxReached}
                    className="text-primary"
                  >
                    {isPending ? (
                      <Loader className="mr-2 h-4 w-4 spinner" />
                    ) : (
                      <CirclePlus className="mr-2 h-4 w-4" />
                    )}
                    Create &quot;{inputValue.trim()}&quot;
                  </CommandItem>
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {selectedTags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedTags.map((tag) => (
            <Badge key={tag.id} variant="secondary" className="gap-1 pr-1">
              {tag.label}
              <button
                type="button"
                disabled={isPending}
                onClick={() => removeTagById(tag.id)}
                className="ml-1 rounded-full hover:bg-muted-foreground/20 p-0.5"
                aria-label={`Remove ${tag.label}`}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}
