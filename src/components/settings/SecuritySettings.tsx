"use client";
import { useCallback, useEffect, useState } from "react";
import {
  getSecurityStatus,
  type SecurityStatus,
} from "@/actions/security.actions";
import { toastError } from "@/lib/toast";
import Loading from "../Loading";
import ChangePasswordCard from "./security/ChangePasswordCard";
import RecoveryKeyCard from "./security/RecoveryKeyCard";
import SignOutOthersCard from "./security/SignOutOthersCard";

export default function SecuritySettings() {
  const [status, setStatus] = useState<SecurityStatus | null>(null);

  const apply = useCallback(
    (result: Awaited<ReturnType<typeof getSecurityStatus>>) => {
      if (result.success) setStatus(result.data);
      else toastError(result.message);
    },
    [],
  );
  const load = () => getSecurityStatus().then(apply);

  useEffect(() => {
    getSecurityStatus().then(apply);
  }, [apply]);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-medium">Security</h3>
        <p className="text-sm text-muted-foreground">
          Your password, recovery key and signed-in sessions.
        </p>
      </div>
      {status ? (
        <>
          <RecoveryKeyCard status={status} onIssued={load} />
          <ChangePasswordCard
            recoveryKeySet={status.recoveryKeySet}
            onChanged={load}
          />
          <SignOutOthersCard />
        </>
      ) : (
        <Loading />
      )}
    </div>
  );
}
