"use client";
import { useState } from "react";
import { format } from "date-fns";
import { regenerateRecoveryKey } from "@/actions/security.actions";
import type { SecurityStatus } from "@/actions/security.actions";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../ui/card";
import RecoveryKeyReveal from "./RecoveryKeyReveal";

interface RecoveryKeyCardProps {
  status: SecurityStatus;
  onIssued: () => void;
}

export default function RecoveryKeyCard({ status, onIssued }: RecoveryKeyCardProps) {
  const [confirming, setConfirming] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);

  const start = () => {
    setRecoveryKey(null);
    setError("");
    setConfirming(true);
  };

  const cancel = () => {
    setConfirming(false);
    setCurrentPassword("");
    setError("");
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setPending(true);
    let result;
    try {
      result = await regenerateRecoveryKey({ currentPassword });
    } catch {
      setError("No recovery key was received. Any previous key may no longer work. Try again to get a new key.");
      return;
    } finally {
      setPending(false);
    }
    if (!result.success) {
      setError(result.message);
      return;
    }
    cancel();
    setRecoveryKey(result.data.recoveryKey);
    onIssued();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Recovery key</CardTitle>
        <CardDescription>
          {status.recoveryKeySet && status.recoveryKeyCreatedAt
            ? `Created ${format(status.recoveryKeyCreatedAt, "PP")}`
            : "Set up a recovery key so you can reset your password if you forget it."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {recoveryKey && <RecoveryKeyReveal recoveryKey={recoveryKey} />}
        {!confirming && (
          <Button type="button" variant="outline" onClick={start}>
            {status.recoveryKeySet
              ? "Regenerate recovery key"
              : "Generate recovery key"}
          </Button>
        )}
        {confirming && (
          <form method="POST" onSubmit={submit} className="space-y-3">
            {status.recoveryKeySet && (
              <p className="text-sm text-muted-foreground">
                A new key replaces your current one: the old key stops working.
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="recovery-current-password">Current password</Label>
              <Input
                id="recovery-current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            {error && <p className="text-sm text-red-500">{error}</p>}
            <div className="flex gap-2">
              <Button type="submit" disabled={pending || !currentPassword}>
                Confirm
              </Button>
              <Button type="button" variant="ghost" onClick={cancel}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
