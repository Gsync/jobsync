"use client";
import { useState } from "react";
import { Check, Copy, Download } from "lucide-react";
import { toastError } from "@/lib/toast";
import { Button } from "../../ui/button";

function download(recoveryKey: string) {
  const blob = new Blob([`JobSync recovery key: ${recoveryKey}\n`], {
    type: "text/plain",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "jobsync-recovery-key.txt";
  link.click();
  URL.revokeObjectURL(url);
}

export default function RecoveryKeyReveal({
  recoveryKey,
}: {
  recoveryKey: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied(true);
    } catch {
      toastError("Couldn't copy to clipboard. Please copy the key manually.");
    }
  };

  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/50 p-4">
      <p className="text-sm font-medium">Your new recovery key</p>
      <p className="font-mono text-lg tracking-wider">{recoveryKey}</p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => download(recoveryKey)}
        >
          <Download className="h-3.5 w-3.5" />
          Download .txt
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        This is the only time the key is shown. Store it somewhere safe, such as
        a password manager. If you lose it, generate a new one here, or ask
        your server operator to reset your password.
      </p>
    </div>
  );
}
