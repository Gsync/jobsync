import type { DocumentSortField, ProfileDocument } from "@/models/profile.model";
import type { SortState } from "@/models/sort.model";

const time = (date: Date) => new Date(date).getTime();

const COMPARE: Record<
  DocumentSortField,
  (a: ProfileDocument, b: ProfileDocument) => number
> = {
  title: (a, b) => a.title.localeCompare(b.title),
  type: (a, b) => a.type.localeCompare(b.type),
  createdAt: (a, b) => time(a.createdAt) - time(b.createdAt),
  updatedAt: (a, b) => time(a.updatedAt) - time(b.updatedAt),
  jobCount: (a, b) => a.jobCount - b.jobCount,
};

// Must agree with getResumeList, which picks the resumes on each page: the
// default resume leads only while no column is sorted.
export function sortDocuments(
  documents: ProfileDocument[],
  sort: SortState<DocumentSortField> | null,
): ProfileDocument[] {
  const flip = sort?.dir === "desc" ? -1 : 1;
  return [...documents].sort((a, b) => {
    const primary = sort
      ? COMPARE[sort.field](a, b) * flip
      : Number(!!b.isDefault) - Number(!!a.isDefault);
    return primary || time(b.createdAt) - time(a.createdAt);
  });
}
