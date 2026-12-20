"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { authenticate } from "@/actions/auth.actions";
import { completeSetup } from "@/actions/setup.actions";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { setupFormSchema, type SetupValues } from "@/models/setupForm.schema";
import Loading from "../Loading";

const FIELDS: {
  name: keyof SetupValues;
  label: string;
  type: string;
  autoComplete: string;
  description?: string;
}[] = [
  { name: "secret", label: "Setup secret", type: "text", autoComplete: "off" },
  { name: "name", label: "Full Name", type: "text", autoComplete: "name" },
  { name: "email", label: "Email", type: "email", autoComplete: "email" },
  {
    name: "newPassword",
    label: "Password",
    type: "password",
    autoComplete: "new-password",
    description: "At least 15 characters. A passphrase works well.",
  },
  {
    name: "confirmPassword",
    label: "Confirm password",
    type: "password",
    autoComplete: "new-password",
  },
];

export default function SetupForm({ requireSecret }: { requireSecret: boolean }) {
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setError] = useState("");
  const router = useRouter();
  const form = useForm<SetupValues>({
    resolver: zodResolver(setupFormSchema(requireSecret)),
    mode: "onChange",
    defaultValues: {
      ...(requireSecret && { secret: "" }),
      name: "",
      email: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  const onSubmit = (data: SetupValues) => {
    startTransition(async () => {
      setError("");
      const result = await completeSetup(data);
      if (!result.success) {
        setError(result.message);
        return;
      }
      const formData = new FormData();
      formData.set("email", data.email);
      formData.set("password", data.newPassword);
      const authError = await authenticate("", formData);
      if (authError) {
        setError(authError);
      } else {
        router.push("/dashboard/start");
      }
    });
  };

  return (
    <Form {...form}>
      <form method="POST" onSubmit={form.handleSubmit(onSubmit)}>
        <div className="grid gap-4">
          {FIELDS.filter((f) => requireSecret || f.name !== "secret").map((f) => (
            <FormField
              key={f.name}
              control={form.control}
              name={f.name}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{f.label}</FormLabel>
                  <FormControl>
                    <Input
                      type={f.type}
                      autoComplete={f.autoComplete}
                      spellCheck={false}
                      autoCapitalize="off"
                      {...field}
                    />
                  </FormControl>
                  {f.description && (
                    <FormDescription>{f.description}</FormDescription>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />
          ))}
          <Button type="submit" disabled={isPending} className="w-full">
            {isPending ? <Loading /> : "Create administrator"}
          </Button>
          <div
            className="flex h-8 items-end space-x-1"
            aria-live="polite"
            aria-atomic="true"
          >
            {errorMessage && (
              <p className="text-sm text-red-500">{errorMessage}</p>
            )}
          </div>
        </div>
      </form>
    </Form>
  );
}
