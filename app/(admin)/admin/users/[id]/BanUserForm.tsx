"use client";

import { useActionState, useRef } from "react";
import { banUserAction, unbanUserAction } from "@/app/actions/admin-ban";
import type { AdminFormState } from "@/app/actions/admin";
import { ConfirmDialog, useConfirmGate } from "@/components/console/confirm-action";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function BanUserForm({
  userId,
  isBanned,
  bannedReason,
  isSelf,
}: {
  userId: string;
  isBanned: boolean;
  bannedReason: string | null;
  isSelf: boolean;
}) {
  const [state, formAction, pending] = useActionState<AdminFormState, FormData>(
    isBanned ? unbanUserAction : banUserAction,
    undefined,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const confirm = useConfirmGate(state);

  if (isSelf) {
    return <p className="text-sm text-muted-foreground">You cannot ban yourself.</p>;
  }

  return (
    <form ref={formRef} action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="userId" value={userId} />
      {isBanned ? (
        <p className="text-sm text-muted-foreground">
          Banned{bannedReason ? `: ${bannedReason}` : "."} Lifting the ban restores
          sign-in only. Credits, orders and project flags stay as they are.
        </p>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="ban-reason">Reason</Label>
          <Input
            id="ban-reason"
            name="reason"
            type="text"
            required
            maxLength={500}
            placeholder="e.g. fraudulent submissions"
          />
        </div>
      )}
      {(state?.error || state?.ok) && <FormAlerts error={state?.error} ok={state?.ok} />}
      <Button
        type="button"
        size="sm"
        className="w-full"
        variant={isBanned ? "outline" : "destructive"}
        disabled={pending}
        onClick={() => {
          if (!isBanned && !formRef.current?.reportValidity()) return;
          confirm.request();
        }}
      >
        {isBanned ? "Lift ban" : "Ban user"}
      </Button>
      <ConfirmDialog
        open={confirm.open}
        onOpenChange={(next) => (next ? confirm.request() : confirm.dismiss())}
        title={isBanned ? "Lift this ban?" : "Ban this user?"}
        description={
          isBanned
            ? "They will be able to sign in again. Nothing that was revoked is restored."
            : "Signs them out and blocks access. Revokes all credits, cancels pending orders, and flags every project. Lifting the ban later does not restore these."
        }
        confirmLabel={isBanned ? "Lift ban" : "Ban user"}
        pendingLabel="Working…"
        pending={pending}
        destructive={!isBanned}
        typeToConfirm={isBanned ? undefined : "ban"}
        onConfirm={() => formRef.current?.requestSubmit()}
      />
    </form>
  );
}
