import { redirect } from "next/navigation";

// Post-sign-in landing; Phase 5 sends keyless users to Settings → Security
export default function StartPage() {
  redirect("/dashboard");
}
