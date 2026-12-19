"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { changePassword } from "@/actions/security.actions";
import { ChangePasswordSchema } from "@/models/security.schema";
import { toastSuccess } from "@/lib/toast";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "../../ui/form";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Switch } from "../../ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "../../ui/card";
import RecoveryKeyReveal from "./RecoveryKeyReveal";
import SignInAgainNotice from "./SignInAgainNotice";

type Values = z.infer<typeof ChangePasswordSchema>;

const FIELDS: {
  name: "currentPassword" | "newPassword" | "confirmPassword";
  label: string;
  autoComplete: string;
  description?: string;
}[] = [
  { name: "currentPassword", label: "Current password", autoComplete: "current-password" },
  {
    name: "newPassword",
    label: "New password",
    autoComplete: "new-password",
    description: "At least 15 characters. A passphrase works well.",
  },
  { name: "confirmPassword", label: "Confirm new password", autoComplete: "new-password" },
];

interface ChangePasswordCardProps {
  recoveryKeySet: boolean;
  onChanged: () => void;
}

export default function ChangePasswordCard({
  recoveryKeySet,
  onChanged,
}: ChangePasswordCardProps) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const form = useForm<Values>({
    resolver: zodResolver(ChangePasswordSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
      replaceRecoveryKey: !recoveryKeySet,
    },
  });

  // A key saved in the Recovery key card makes replacement opt-in
  useEffect(() => {
    if (!recoveryKeySet) return;
    if (form.getFieldState("replaceRecoveryKey").isDirty) return;
    form.setValue("replaceRecoveryKey", false);
  }, [recoveryKeySet, form]);

  const onSubmit = async (values: Values) => {
    setError("");
    const result = await changePassword(values);
    if (!result.success) {
      setError(result.message);
      return;
    }
    setRecoveryKey(result.data.recoveryKey);
    form.reset({
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
      replaceRecoveryKey: !recoveryKeySet && !result.data.recoveryKey,
    });
    // A refresh would bounce a signed-out browser to sign-in, losing the key
    if (!result.data.sessionRefreshed) {
      setSignedOut(true);
      return;
    }
    toastSuccess("Password changed. Other sessions were signed out.");
    onChanged();
    router.refresh();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Change password</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {recoveryKey && <RecoveryKeyReveal recoveryKey={recoveryKey} />}
        {signedOut && <SignInAgainNotice message="Password changed. Sign in again." />}
        <Form {...form}>
          <form method="POST" onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            {FIELDS.map((f) => (
              <FormField
                key={f.name}
                control={form.control}
                name={f.name}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{f.label}</FormLabel>
                    <FormControl>
                      <Input type="password" autoComplete={f.autoComplete} {...field} />
                    </FormControl>
                    {f.description && <FormDescription>{f.description}</FormDescription>}
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
            <FormField
              control={form.control}
              name="replaceRecoveryKey"
              render={({ field }) => (
                <FormItem className="flex items-center gap-3 space-y-0">
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                  <FormLabel>
                    {recoveryKeySet ? "Replace my recovery key" : "Generate a recovery key"}
                  </FormLabel>
                </FormItem>
              )}
            />
            {error && <p className="text-sm text-red-500">{error}</p>}
            <Button type="submit" disabled={form.formState.isSubmitting}>
              Change password
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
