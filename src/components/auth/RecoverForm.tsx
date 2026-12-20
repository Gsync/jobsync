"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { recoverAccount } from "@/actions/auth.actions";
import { RecoverFormSchema } from "@/models/recoverForm.schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

const fields = [
  { name: "email", label: "Email", type: "email", autoComplete: "email" },
  { name: "recoveryKey", label: "Recovery key", type: "password", autoComplete: "off" },
  { name: "newPassword", label: "New password", type: "password", autoComplete: "new-password" },
  { name: "confirmPassword", label: "Confirm new password", type: "password", autoComplete: "new-password" },
] as const;

type RecoverValues = z.infer<typeof RecoverFormSchema>;

export default function RecoverForm() {
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  const form = useForm<RecoverValues>({
    resolver: zodResolver(RecoverFormSchema),
    defaultValues: { email: "", recoveryKey: "", newPassword: "", confirmPassword: "" },
  });

  async function onSubmit(values: RecoverValues) {
    setError("");
    try {
      const result = await recoverAccount(values);
      if (!result.success) {
        setError(result.message);
        return;
      }
      form.reset();
      setComplete(true);
    } catch {
      setError("Could not confirm the reset. Try again.");
    }
  }

  if (complete) {
    return (
      <p role="status" className="text-sm">
        Your password was reset. Every session was signed out, your recovery key was cleared and your access tokens were deleted; recreate them in Settings.{" "}
        <Link href="/signin" className="font-medium underline">Sign in</Link> to set up a new recovery key.
      </p>
    );
  }

  return (
    <Form {...form}>
      <form method="POST" onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          Enter the key you saved from Security settings and choose a password of at least 15 characters.
          If you have no recovery key, ask your server operator to reset your password.
        </p>
        {fields.map(({ name, label, type, autoComplete }) => (
          <FormField
            key={name}
            control={form.control}
            name={name}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{label}</FormLabel>
                <FormControl>
                  <Input type={type} autoComplete={autoComplete} spellCheck={false} {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        ))}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={form.formState.isSubmitting}>Reset password</Button>
      </form>
    </Form>
  );
}
