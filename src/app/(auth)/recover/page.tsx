import type { Metadata } from "next";
import RecoverForm from "@/components/auth/RecoverForm";

export const metadata: Metadata = { title: "Reset password" };

export default function RecoverPage() {
  return (
    <div className="mx-auto w-full max-w-md px-4">
      <div className="rounded-xl border bg-card p-6 shadow-xs">
        <h1 className="mb-4 text-xl font-semibold">Reset your password</h1>
        <RecoverForm />
      </div>
    </div>
  );
}
