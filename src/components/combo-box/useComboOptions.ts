import { useState } from "react";
import { createActivityType } from "@/actions/activity.actions";
import { addCompany } from "@/actions/company.actions";
import { createContactRole } from "@/actions/contactRole.actions";
import { createJobSource, createLocation } from "@/actions/job.actions";
import { createJobTitle } from "@/actions/jobtitle.actions";
import { canonicalizeEntityValue } from "@/lib/jobs/canonicalize";

export interface ComboOption {
  id: string;
  label: string;
  value: string;
}

type Created = { id: string; label: string; value?: string };
type Result = Created | { success: true; data: Created } | { success: false; message: string };

export const createOption = {
  company: (company: string) => addCompany({ company }),
  title: (label: string) => createJobTitle(label),
  location: (label: string) => createLocation(label),
  source: (label: string) => createJobSource(label),
  contactRole: (label: string) => createContactRole(label),
  activityType: (label: string) => createActivityType(label),
};

export function useComboOptions(
  options: readonly ComboOption[],
  create: (label: string) => Promise<Result>,
) {
  const [added, setAdded] = useState<ComboOption[]>([]);
  const onCreate = async (label: string) => {
    const result = await create(label);
    if ("success" in result && !result.success) throw new Error(result.message);
    const row = "data" in result ? result.data : result;
    // Contact role creation returns only the resolved id and label.
    const option = { ...row, value: row.value ?? canonicalizeEntityValue(row.label) };
    setAdded((prev) => [option, ...prev.filter((item) => item.id !== row.id)]);
    return row.id;
  };

  const local = added.filter((item) => !options.some((o) => o.id === item.id));
  return {
    options: local.length ? [...local, ...options] : options,
    onCreate,
    stripLegalSuffix: create === createOption.company,
  };
}
