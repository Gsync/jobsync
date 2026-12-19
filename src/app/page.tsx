import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getInstanceState } from "@/lib/instance/policy";

export default async function RootPage() {
  const session = await auth();

  if (session?.user) {
    redirect("/dashboard");
  }

  const { setupPending } = await getInstanceState();

  if (setupPending) {
    redirect("/setup");
  } else {
    redirect("/signin");
  }
}
