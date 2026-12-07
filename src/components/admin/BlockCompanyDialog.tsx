"use client";

import { useId, useState, useTransition } from "react";
import { blockCompany, editCompanyBlockReason } from "@/actions/company.actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { COMPANY_BLOCK_REASON_MAX_LENGTH } from "@/lib/constants";
import { toastError, toastSuccess } from "@/lib/toast";

export type BlockTarget = {
  id: string;
  label: string;
  watched?: boolean;
  blockReason?: string | null;
};

type Props = {
  target: BlockTarget | null;
  onClose: () => void;
  onSaved: () => void;
};

export function BlockCompanyDialog({ target, onClose, onSaved }: Props) {
  if (!target) return null;
  return (
    <BlockCompanyForm
      key={target.id}
      target={target}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

function BlockCompanyForm({ target, onClose, onSaved }: Omit<Props, "target"> & {
  target: BlockTarget;
}) {
  const reasonId = useId();
  const [reason, setReason] = useState(target.blockReason ?? "");
  const [pending, startTransition] = useTransition();
  const editing = Boolean(target.blockReason);

  const save = () => {
    if (pending || !reason.trim()) return;
    startTransition(async () => {
      const action = editing ? editCompanyBlockReason : blockCompany;
      const result = await action(target.id, reason);
      if (!result.success) {
        toastError(result.message);
        return;
      }
      toastSuccess(editing ? "Block reason updated" : `${target.label} blocked`);
      onClose();
      onSaved();
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? "Edit block reason" : `Block ${target.label}`}</DialogTitle>
          <DialogDescription>
            {editing ? `Update the reason for blocking ${target.label}.` : (
              <>
                Jobs from {target.label} will no longer be added by you, automations, agent chat, MCP or the browser extension. Jobs you already saved stay.
                {target.watched && " It also leaves your watchlist."}
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor={reasonId}>Reason</Label>
          <Textarea
            id={reasonId}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={COMPANY_BLOCK_REASON_MAX_LENGTH}
            disabled={pending}
            required
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button
            variant={editing ? "default" : "destructive"}
            onClick={save}
            disabled={pending || !reason.trim()}
          >
            {editing ? "Save" : "Block"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
