"use client";

import { startTransition, useActionState } from "react";
import {
  cancelGoalAction,
  openGoalItemAgainAction,
  takeGoalItemOutOfShopAction,
  updateGoalAction,
} from "@/app/actions/communityGoals";
import {
  ConfirmDialog,
  useConfirmGate,
} from "@/components/console/confirm-action";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AdminGoal } from "@/lib/communityGoalTypes";
import LockItemCheckbox from "./LockItemCheckbox";

export function EditGoalForm({ goal }: { goal: AdminGoal }) {
  const [state, formAction, pending] = useActionState(
    updateGoalAction,
    undefined,
  );
  return (
    <details>
      <summary className="cursor-pointer text-sm font-semibold">Edit</summary>
      <form action={formAction} className="mt-3 space-y-3">
        <input type="hidden" name="id" value={goal.id} />
        <Field label="Title" htmlFor={`title${goal.id}`}>
          <Input
            id={`title${goal.id}`}
            name="title"
            required
            defaultValue={goal.title}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Hours logged" htmlFor={`hours${goal.id}`}>
            <Input
              id={`hours${goal.id}`}
              name="targetHours"
              type="number"
              min={1}
              required
              defaultValue={goal.targetHours}
            />
          </Field>
          <Field
            label="Hours shipped (optional)"
            htmlFor={`shippedHours${goal.id}`}
          >
            <Input
              id={`shippedHours${goal.id}`}
              name="targetShippedHours"
              type="number"
              min={1}
              placeholder="Leave blank for none"
              defaultValue={goal.targetShippedHours ?? ""}
            />
          </Field>
          <Field label="End day (UTC)" htmlFor={`end${goal.id}`}>
            <Input
              id={`end${goal.id}`}
              name="endsOn"
              type="date"
              min={goal.startsOn}
              required
              defaultValue={goal.endsOn}
            />
          </Field>
        </div>
        {goal.itemId && <LockItemCheckbox defaultChecked={goal.locksItem} />}
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <FormAlerts error={state?.error} ok={state?.ok} />
      </form>
    </details>
  );
}

export function CancelGoalButton({ id, title }: { id: string; title: string }) {
  const [state, formAction, pending] = useActionState(
    cancelGoalAction,
    undefined,
  );
  const gate = useConfirmGate(state);
  function confirm() {
    const formData = new FormData();
    formData.set("id", id);
    startTransition(() => formAction(formData));
  }
  return (
    <div className="space-y-3">
      <Button type="button" size="sm" variant="outline" onClick={gate.request}>
        Cancel goal
      </Button>
      <ConfirmDialog
        open={gate.open}
        onOpenChange={(open) => (open ? gate.request() : gate.dismiss())}
        title="Cancel this goal?"
        description={`"${title}" will disappear for makers. The shop stays as it is.`}
        confirmLabel="Cancel goal"
        pendingLabel="Cancelling…"
        pending={pending}
        destructive
        onConfirm={confirm}
      />
      <FormAlerts error={state?.error} ok={state?.ok} />
    </div>
  );
}

export function TakeOutOfShopButton({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState(
    takeGoalItemOutOfShopAction,
    undefined,
  );
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" variant="destructive" disabled={pending}>
        {pending ? "Taking it out…" : "Take it out of the shop"}
      </Button>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}

export function OpenItemAgainButton({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState(
    openGoalItemAgainAction,
    undefined,
  );
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Opening it…" : "Let people buy it again"}
      </Button>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}
