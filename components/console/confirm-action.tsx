"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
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

export function useConfirmGate<S>(result: S) {
  const [open, setOpen] = useState(false);
  const seen = useRef(result);

  useEffect(() => {
    if (seen.current !== result) {
      seen.current = result;
      setOpen(false);
    }
  }, [result]);

  return {
    open,
    request: () => setOpen(true),
    dismiss: () => setOpen(false),
  };
}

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
  description: ReactNode;
  preview?: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  pending?: boolean;
  destructive?: boolean;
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