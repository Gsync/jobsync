"use client";
import { useState } from "react";
import { setRegistrationEnabled } from "@/actions/instanceSettings.actions";
import type { RegistrationPolicy } from "@/lib/instance/policy";
import { toastError, toastSuccess } from "@/lib/toast";
import { Label } from "../ui/label";
import { Switch } from "../ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";

interface AdministrationSettingsProps {
  initialPolicy: RegistrationPolicy;
}

export default function AdministrationSettings({
  initialPolicy,
}: AdministrationSettingsProps) {
  const [open, setOpen] = useState(initialPolicy.open);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async (enabled: boolean) => {
    setSaving(true);
    const result = await setRegistrationEnabled(enabled);
    setSaving(false);
    if (!result.success) {
      toastError(result.message);
      return;
    }
    setOpen(enabled);
    toastSuccess(enabled ? "Registration is open." : "Registration is closed.");
  };

  const onToggle = (checked: boolean) => {
    if (checked) setConfirming(true);
    else save(false);
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-medium">Administration</h3>
        <p className="text-sm text-muted-foreground">
          Settings that apply to everyone on this server.
        </p>
      </div>
      <div className="flex items-center gap-3">
        <Switch
          id="registration-enabled"
          checked={open}
          disabled={saving || initialPolicy.forcedClosed}
          onCheckedChange={onToggle}
        />
        <Label htmlFor="registration-enabled">
          Allow anyone to create an account
        </Label>
      </div>
      {initialPolicy.forcedClosed && (
        <p className="text-sm text-muted-foreground">
          DISABLE_REGISTRATION=true is set on the server, so registration stays
          closed.
        </p>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Open registration?</AlertDialogTitle>
            <AlertDialogDescription>
              Anyone who can reach this server will be able to create an
              account and use its shared AI credentials. To add one person, run
              create-user on the server instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => save(true)}>
              Open registration
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
