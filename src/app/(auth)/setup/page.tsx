import { Metadata } from "next";
import { redirect } from "next/navigation";
import SetupForm from "@/components/auth/SetupForm";
import { getInstanceState } from "@/lib/instance/policy";
import { isSetupSecretRequired } from "../../../../scripts/accounts/setup";

export const metadata: Metadata = {
  title: "Set Up JobSync",
};

export default async function Setup() {
  const { setupPending } = await getInstanceState();
  if (!setupPending) redirect("/signin");
  const requireSecret = isSetupSecretRequired();

  return (
    <div className="mx-auto w-full max-w-md px-4">
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold tracking-tight">Welcome to JobSync</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Create the administrator account
        </p>
      </div>
      <div className="rounded-xl border bg-card p-6 shadow-xs">
        {requireSecret && (
          <p className="mb-5 text-sm text-muted-foreground">
            Get a setup secret by running{" "}
            <code className="break-all">
              docker exec -it jobsync_app node scripts/dist/accounts.js
              setup-secret
            </code>{" "}
            on the server. It expires after one hour.
          </p>
        )}
        <SetupForm requireSecret={requireSecret} />
      </div>
    </div>
  );
}
