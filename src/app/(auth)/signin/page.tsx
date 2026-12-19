import { Metadata } from "next";
import AuthCard from "@/components/auth/AuthCard";
import { getInstanceState } from "@/lib/instance/policy";

export const metadata: Metadata = {
  title: "Sign In",
};

export default async function Signin() {
  const { registration } = await getInstanceState();
  return <AuthCard mode="signin" registrationOpen={registration.open} />;
}
