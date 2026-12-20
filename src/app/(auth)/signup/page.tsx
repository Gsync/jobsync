import { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthCard from "@/components/auth/AuthCard";
import { getInstanceState } from "@/lib/instance/policy";

export const metadata: Metadata = {
  title: "Sign Up",
};

export default async function Signup() {
  const { registration } = await getInstanceState();
  if (!registration.open) redirect("/signin");
  return <AuthCard mode="signup" registrationOpen />;
}
