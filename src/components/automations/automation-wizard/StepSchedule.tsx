"use client";

import type { UseFormReturn } from "react-hook-form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import type { CreateAutomationInput } from "@/models/automation.schema";
import { RUN_SLOTS, slotKey } from "./wizardConfig";

export function StepSchedule({
  form,
  takenSlots,
}: {
  form: UseFormReturn<CreateAutomationInput>;
  takenSlots: Set<string>;
}) {
  return (
    <FormField
      control={form.control}
      name="scheduleHour"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Daily Run Time</FormLabel>
          <Select
            onValueChange={(val) => {
              const slot = RUN_SLOTS.find((s) => s.value === val);
              if (!slot) return;
              field.onChange(slot.hour);
              form.setValue("scheduleMinute", slot.minute);
              form.clearErrors("scheduleHour");
            }}
            value={slotKey(field.value, form.getValues("scheduleMinute") ?? 0)}
          >
            <FormControl>
              <SelectTrigger>
                <SelectValue placeholder="Select time" />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {RUN_SLOTS.map((slot) => (
                <SelectItem key={slot.value} value={slot.value}>
                  {slot.label}
                  {takenSlots.has(slot.value) && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      In use
                    </span>
                  )}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormDescription>
            The automation will run daily at this time (server timezone). Times
            are 20 minutes apart, so three automations can run each hour.
          </FormDescription>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
