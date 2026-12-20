import { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthCard from "@/components/auth/AuthCard";
import { getInstanceState } from "@/lib/instance/policy";

export const metadata: Metadata = {
  title: "Sign In",
};

export default async function Signin() {
  const { setupPending, registration } = await getInstanceState();
  if (setupPending) redirect("/setup");
  return <AuthCard mode="signin" registrationOpen={registration.open} />;
}
