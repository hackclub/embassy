"use client";

import { useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Confirmation step for an action an admin cannot take back.
 *
 * The queue is a work list, so the happy path stays one click: this is only for
 * the steps that move money or destroy a named thing. It states what will
 * happen — the caller passes the resulting state as `preview`, which is the part
 * an admin can't work out for themselves — and `typeToConfirm` adds a deliberate
 * pause for the worst case.
 *
 * Controlled, like `RefundDialog`: the caller owns `open`, so a trigger can be a
 * form submit button or an icon button without this file knowing about either.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  preview,
  confirmLabel,
  pendingLabel,
  pending = false,
  destructive = false,
  typeToConfirm,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** The consequence, in words. Stated here rather than left to the label. */
  description: ReactNode;
  /** The before → after the admin is agreeing to. */
  preview?: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  pending?: boolean;
  /** Red for anything that removes credits or a record. */
  destructive?: boolean;
  /** When set, the admin must type this exact string to unlock the confirm. */
  typeToConfirm?: string;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {preview}
        {/* The gate lives inside the popup so that closing the dialog discards
            whatever was typed. base-ui unmounts a closed popup, so reopening
            never starts pre-armed with the previous value. */}
        <ConfirmFooter
          typeToConfirm={typeToConfirm}
          confirmLabel={confirmLabel}
          pendingLabel={pendingLabel}
          pending={pending}
          destructive={destructive}
          onConfirm={onConfirm}
        />
      </DialogContent>
    </Dialog>
  );
}

function ConfirmFooter({
  typeToConfirm,
  confirmLabel,
  pendingLabel,
  pending,
  destructive,
  onConfirm,
}: {
  typeToConfirm?: string;
  confirmLabel: string;
  pendingLabel?: string;
  pending: boolean;
  destructive: boolean;
  onConfirm: () => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const expected = typeToConfirm?.trim();
  const unlocked = !expected || typed.trim() === expected;
  // Only nag once there is something to be wrong about, so an empty field isn't
  // announced as an error the moment the dialog opens.
  const mismatch = Boolean(expected) && typed.length > 0 && !unlocked;

  return (
    <>
      {expected && (
        <div className="space-y-1.5">
          <Label htmlFor={id} className="text-muted-foreground">
            Type{" "}
            <span className="font-mono text-foreground">{expected}</span> to confirm
          </Label>
          <Input
            id={id}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-invalid={mismatch || undefined}
            aria-describedby={mismatch ? `${id}-hint` : undefined}
          />
          {mismatch && (
            <p id={`${id}-hint`} className="text-xs text-destructive">
              That doesn&apos;t match {expected}.
            </p>
          )}
        </div>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <Button
          variant={destructive ? "destructive" : "default"}
          onClick={onConfirm}
          disabled={pending || !unlocked}
        >
          {pending ? (pendingLabel ?? confirmLabel) : confirmLabel}
        </Button>
      </DialogFooter>
    </>
  );
}