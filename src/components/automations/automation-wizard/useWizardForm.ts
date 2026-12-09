"use client";

import { useState, useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  CreateAutomationSchema,
  type CreateAutomationInput,
} from "@/models/automation.schema";
import {
  createAutomation,
  updateAutomation,
} from "@/actions/automation.actions";
import { toastSuccess, toastError } from "@/lib/toast";
import type { AutomationWithResume, JobBoard } from "@/models/automation.model";
import type { AtsConfigValue } from "../AtsSearchStep";
import {
  EMPTY_ATS,
  STEPS,
  nextFreeSlot,
  parseEditSourceConfig,
  slotKey,
  type AtsKey,
} from "./wizardConfig";
import { formatRunTime } from "@/lib/scraper/schedule";

interface UseWizardFormArgs {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  automations: AutomationWithResume[];
  onSuccess: (saved?: AutomationWithResume) => void;
  editAutomation?: AutomationWithResume | null;
  // Fork addition: open the wizard filled from this automation and save it as a new one.
  cloneFrom?: AutomationWithResume | null;
}

// Name of a clone: "<name> (copy)", kept within the 100-character limit.
export function cloneName(name: string): string {
  const suffix = " (copy)";
  return name.slice(0, 100 - suffix.length) + suffix;
}

export function useWizardForm({
  open,
  onOpenChange,
  automations,
  onSuccess,
  editAutomation,
  cloneFrom,
}: UseWizardFormArgs) {
  // Hours already claimed by the user's other automations: one automation per
  // 20-minute slot, so the schedule step rejects a taken slot.
  const takenSlots = new Set(
    automations
      .filter((a) => a.id !== editAutomation?.id)
      .map((a) => slotKey(a.scheduleHour, a.scheduleMinute ?? 0)),
  );
  // What a clone can't keep: its name (gets " (copy)") and its run-time slot
  // (moves to the next free one). Run history and discovered jobs stay with the original.
  const source = editAutomation ?? cloneFrom ?? null;
  const cloneSlot = cloneFrom
    ? nextFreeSlot(cloneFrom.scheduleHour, cloneFrom.scheduleMinute ?? 0, takenSlots)
    : null;
  const initialValues = (): CreateAutomationInput => ({
    name: cloneFrom ? cloneName(cloneFrom.name) : (source?.name ?? ""),
    jobBoard: (source?.jobBoard as JobBoard) ?? "greenhouse",
    keywords: source?.keywords ?? "",
    location: source?.location ?? "",
    sourceConfig: parseEditSourceConfig(source?.sourceConfig),
    resumeId: source?.resumeId ?? "",
    matchThreshold: source?.matchThreshold ?? 80,
    scheduleHour: cloneSlot?.hour ?? source?.scheduleHour ?? 8,
    scheduleMinute: cloneSlot?.minute ?? source?.scheduleMinute ?? 0,
  });
  const [step, setStep] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [previousInputs, setPreviousInputs] = useState({ open, editAutomation, cloneFrom });

  if (
    previousInputs.open !== open ||
    previousInputs.editAutomation !== editAutomation ||
    previousInputs.cloneFrom !== cloneFrom
  ) {
    setPreviousInputs({ open, editAutomation, cloneFrom });
    if (open) setStep(0);
  }

  const form = useForm<CreateAutomationInput>({
    resolver: zodResolver(CreateAutomationSchema),
    mode: "onChange",
    defaultValues: initialValues(),
  });

  useEffect(() => {
    if (open) {
      form.reset(initialValues());
    }
    // initialValues reads only these inputs; the slot is fixed when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editAutomation, cloneFrom, form]);

  const [
    name,
    jobBoard,
    keywords,
    location,
    sourceConfig,
    resumeId,
    matchThreshold,
    scheduleHour,
    scheduleMinute,
  ] = useWatch({
    control: form.control,
    name: [
      "name",
      "jobBoard",
      "keywords",
      "location",
      "sourceConfig",
      "resumeId",
      "matchThreshold",
      "scheduleHour",
      "scheduleMinute",
    ],
  });
  const formValues: CreateAutomationInput = {
    name,
    jobBoard,
    keywords,
    location,
    sourceConfig,
    resumeId,
    matchThreshold,
    scheduleHour,
    scheduleMinute,
  };

  const onSubmit = async (data: CreateAutomationInput) => {
    setIsSubmitting(true);
    try {
      const result = editAutomation
        ? await updateAutomation(editAutomation.id, data)
        : await createAutomation(data);

      if (result.success) {
        toastSuccess(
          editAutomation
            ? "Your automation has been updated successfully."
            : "Your automation has been created and will run at the scheduled time.",
          editAutomation ? "Automation updated" : cloneFrom ? "Automation cloned" : "Automation created",
        );
        form.reset();
        setStep(0);
        onOpenChange(false);
        onSuccess(result.data);
      } else {
        toastError(result.message || "Something went wrong");
      }
    } catch (error) {
      toastError("Failed to save automation");
    } finally {
      setIsSubmitting(false);
    }
  };

  const atsKey: AtsKey = formValues.jobBoard;
  const atsConfig: AtsConfigValue =
    formValues.sourceConfig?.[atsKey] ?? EMPTY_ATS;

  const canGoNext = () => {
    switch (step) {
      case 0:
        return (formValues.name?.trim().length ?? 0) > 0;
      case 1:
        return (atsConfig.companies?.length ?? 0) > 0;
      case 2:
        return (formValues.resumeId?.length ?? 0) > 0;
      case 3:
      case 4:
        return true;
      default:
        return false;
    }
  };

  const nextStep = () => {
    const minute = formValues.scheduleMinute ?? 0;
    if (step === 4 && takenSlots.has(slotKey(formValues.scheduleHour, minute))) {
      form.setError("scheduleHour", {
        message: `Another automation already runs at ${formatRunTime(
          formValues.scheduleHour ?? 8,
          minute,
        )}. Please choose a different time.`,
      });
      return;
    }
    if (step < STEPS.length - 1) {
      setStep(step + 1);
    }
  };

  const prevStep = () => {
    if (step > 0) {
      setStep(step - 1);
    }
  };

  const handleClose = () => {
    form.reset();
    setStep(0);
    onOpenChange(false);
  };

  return {
    form,
    formValues,
    step,
    isSubmitting,
    atsKey,
    atsConfig,
    takenSlots,
    canGoNext,
    nextStep,
    prevStep,
    handleClose,
    onSubmit,
  };
}
