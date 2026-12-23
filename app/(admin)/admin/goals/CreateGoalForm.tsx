"use client";

import { useActionState, useState } from "react";
import { createGoalAction } from "@/app/actions/communityGoals";
import Field from "@/components/console/field";
import FormAlerts from "@/components/console/form-alerts";
import SelectField from "@/components/console/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { noGoalItem } from "@/lib/communityGoalTypes";
import LockItemCheckbox from "./LockItemCheckbox";

export default function CreateGoalForm({
  items,
  today,
}: {
  items: { id: string; name: string }[];
  today: string;
}) {
  const [state, formAction, pending] = useActionState(
    createGoalAction,
    undefined,
  );
  const [itemId, setItemId] = useState(items[0]?.id ?? noGoalItem);
  const [typedTitle, setTypedTitle] = useState<string | null>(null);
  const itemName = items.find((item) => item.id === itemId)?.name;
  const title = typedTitle ?? (itemName ? `Save the ${itemName}` : "");

  return (
    <form action={formAction} className="space-y-4">
      <Field label="Shop item">
        <SelectField
          name="itemId"
          aria-label="Shop item"
          options={[
            ...items.map((item) => ({ value: item.id, label: item.name })),
            { value: noGoalItem, label: "No shop item" },
          ]}
          onChange={setItemId}
        />
      </Field>
      <Field label="Title" htmlFor="goalTitle">
        <Input
          id="goalTitle"
          name="title"
          required
          placeholder="Keep Embassy open longer"
          value={title}
          onChange={(event) => setTypedTitle(event.target.value)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Hours logged" htmlFor="goalHours">
          <Input
            id="goalHours"
            name="targetHours"
            type="number"
            min={1}
            required
            defaultValue={500}
          />
        </Field>
        <Field label="Hours shipped (optional)" htmlFor="goalShippedHours">
          <Input
            id="goalShippedHours"
            name="targetShippedHours"
            type="number"
            min={1}
            placeholder="Leave blank for none"
          />
        </Field>
        <Field label="Start day (UTC)" htmlFor="goalStart">
          <Input
            id="goalStart"
            name="startsOn"
            type="date"
            required
            defaultValue={today}
          />
        </Field>
        <Field label="Length in days" htmlFor="goalLength">
          <Input
            id="goalLength"
            name="lengthDays"
            type="number"
            min={1}
            required
            defaultValue={7}
          />
        </Field>
      </div>
      {itemId !== noGoalItem && <LockItemCheckbox defaultChecked />}
      <p className="text-sm text-muted-foreground">
        If you set both, both have to be reached. Shipped counts the hours on
        projects submitted during the goal, except rejected ones. Journal hours
        count once they are approved.
      </p>
      <Button type="submit" disabled={pending}>
        {pending ? "Starting…" : "Set goal"}
      </Button>
      <FormAlerts error={state?.error} ok={state?.ok} />
    </form>
  );
}
