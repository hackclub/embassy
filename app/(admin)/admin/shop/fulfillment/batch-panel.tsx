"use client";

import { useActionState, useState } from "react";
import { BoxesIcon, PlusIcon, Trash2Icon } from "lucide-react";
import {
  createBatchAction,
  deleteBatchAction,
  type BatchFormState,
} from "@/app/actions/batches";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type Batch = { id: string; name: string; orderCount: number };

/**
 * Named piles of orders, for working a post-office run in chunks. The name is
 * generated as a random word pair (apple-orange) so nobody has to invent one,
 * and can be overridden. Deleting a batch only releases its orders.
 */
export default function BatchPanel({
  batches,
  selectedIds,
}: {
  batches: Batch[];
  /** The queue's current selection, batched as-is. */
  selectedIds: string[];
}) {
  const [createState, createAction, creating] = useActionState<
    BatchFormState,
    FormData
  >(createBatchAction, undefined);
  const [name, setName] = useState("");

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BoxesIcon className="size-4" />
          Batches
        </CardTitle>
        <CardDescription>
          Group orders into named batches so a post-office run is one group at a
          time. Select orders in the table, then batch them below.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form action={createAction} className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1 space-y-1.5">
            <label
              htmlFor="new-batch-name"
              className="text-xs font-medium text-muted-foreground"
            >
              Batch name
            </label>
            <Input
              id="new-batch-name"
              name="batchName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder="leave blank for a random name"
              className="h-8 text-sm"
            />
          </div>
          {/* Selection is client state, so the ids ride along as hidden fields. */}
          {selectedIds.map((id) => (
            <input key={id} type="hidden" name="orderId" value={id} />
          ))}
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={creating || selectedIds.length === 0}
          >
            <PlusIcon />
            {creating
              ? "Batching…"
              : selectedIds.length === 0
                ? "Select orders to batch"
                : `Batch ${selectedIds.length} selected`}
          </Button>
        </form>

        {createState?.error && (
          <p role="alert" className="text-sm text-destructive">
            {createState.error}
          </p>
        )}
        {createState?.ok && (
          <p className="text-sm text-status-success-fg">{createState.ok}</p>
        )}

        {batches.length === 0 ? (
          <p className="text-sm text-muted-foreground">No batches yet.</p>
        ) : (
          <ul className="flex flex-wrap gap-2" role="list">
            {batches.map((batch) => (
              <BatchChip key={batch.id} batch={batch} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function BatchChip({ batch }: { batch: Batch }) {
  const [state, action, pending] = useActionState<BatchFormState, FormData>(
    deleteBatchAction,
    undefined,
  );
  return (
    <li>
      <form action={action} className="flex items-center gap-1">
        <input type="hidden" name="batchId" value={batch.id} />
        <span className="inline-flex h-8 items-center gap-2 rounded-lg border px-3 text-sm">
          <span className="font-medium">{batch.name}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {batch.orderCount}
          </span>
        </span>
        <Button
          type="submit"
          size="icon-sm"
          variant="ghost"
          disabled={pending}
          aria-label={`Delete batch ${batch.name}`}
        >
          <Trash2Icon />
        </Button>
      </form>
      {state?.error && (
        <span role="alert" className="mt-1 block text-xs text-destructive">
          {state.error}
        </span>
      )}
    </li>
  );
}