"use client";

import { useActionState } from "react";
import { DicesIcon, MegaphoneIcon, TrashIcon } from "lucide-react";
import {
  discardRaffleAction,
  drawRaffleAction,
  publishRaffleAction,
} from "@/app/actions/raffle";
import { Button } from "@/components/ui/button";
import FormAlerts from "@/components/console/form-alerts";

export function DrawRaffleButton() {
  const [state, formAction, pending] = useActionState(
    drawRaffleAction,
    undefined,
  );
  return (
    <div className="space-y-3">
      <form action={formAction}>
        <Button type="submit" disabled={pending}>
          <DicesIcon />
          {pending ? "Drawing…" : "Run raffle"}
        </Button>
      </form>
      {(state?.error || state?.ok) && (
        <FormAlerts error={state?.error} ok={state?.ok} />
      )}
    </div>
  );
}

export function PublishDrawButton({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState(
    publishRaffleAction,
    undefined,
  );
  return (
    <div className="space-y-3">
      <form action={formAction}>
        <input type="hidden" name="id" value={id} />
        <Button type="submit" disabled={pending}>
          <MegaphoneIcon />
          {pending ? "Publishing…" : "Verify & publish winner"}
        </Button>
      </form>
      {(state?.error || state?.ok) && (
        <FormAlerts error={state?.error} ok={state?.ok} />
      )}
    </div>
  );
}

export function DiscardDrawButton({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState(
    discardRaffleAction,
    undefined,
  );
  return (
    <div className="space-y-3">
      <form action={formAction}>
        <input type="hidden" name="id" value={id} />
        <Button type="submit" variant="outline" disabled={pending}>
          <TrashIcon />
          {pending ? "Discarding…" : "Discard draft"}
        </Button>
      </form>
      {(state?.error || state?.ok) && (
        <FormAlerts error={state?.error} ok={state?.ok} />
      )}
    </div>
  );
}
