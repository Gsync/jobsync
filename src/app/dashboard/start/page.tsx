import { redirect } from "next/navigation";
import { getSecurityStatus } from "@/actions/security.actions";

// Post-sign-in landing: a user with no recovery key is offered one first
export default async function StartPage() {
  const status = await getSecurityStatus();
  if (status.success && !status.data.recoveryKeySet) {
    redirect("/dashboard/settings?tab=security");
  }
  redirect("/dashboard");
}
