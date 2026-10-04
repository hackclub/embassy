"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { BoxesIcon, DownloadIcon, Trash2Icon } from "lucide-react";
import {
  createPassportBatchAction,
  deletePassportBatchAction,
  exportBatchEmailsAction,
  updateBatchStateAction,
  type PassportBatchState,
} from "@/app/actions/passport-batches";
import { ConfirmDialog } from "@/components/console/confirm-action";
import { useToast } from "@/components/console/toaster";
import PageHeader from "@/components/console/page-header";
import StatusBadge from "@/components/console/status-badge";
import { mapOrderStateToVariant } from "@/components/console/status-variant";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ORDER_TRANSITIONS } from "@/lib/constants";

type BatchRow = { id: string; name: string; orderCount: number };
type OrderRow = {
  id: string;
  recipientName: string | null;
  recipientEmail: string | null;
  currentState: string;
  createdAt: string;
};

const STATE_LABEL: Record<string, string> = {
  AWAITING_RECIPIENT_DETAILS: "Awaiting details",
  RECIPIENT_DETAILS_RECEIVED: "Details received",
  DRAFTING: "Drafting",
  DRAFT_READY: "Draft ready",
  SENT_TO_HQ: "Sent to HQ",
  RECEIVED_FROM_HQ: "Received from HQ",
  SHIPPING: "Shipping",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  ERROR: "Error",
};

/**
 * "Select the newest N" / "select the oldest N" with the count typed in, rather
 * than a fixed set of preset buttons. Enter submits, so the whole control can
 * be driven from the keyboard.
 */
function NumberSelect({
  label,
  value,
  onChange,
  onApply,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onApply: (count: number) => void;
  disabled: boolean;
}) {
  const count = Number(value);
  const valid = Number.isInteger(count) && count > 0;

  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onApply(count);
      }}
    >
      <label className="sr-only" htmlFor={`select-${label.toLowerCase()}-count`}>
        How many {label.toLowerCase()} orders to select
      </label>
      <span className="text-sm text-muted-foreground">{label}</span>
      <Input
        id={`select-${label.toLowerCase()}-count`}
        type="number"
        min={1}
        step={1}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        className="h-8 w-16"
        disabled={disabled}
      />
      <Button type="submit" size="sm" variant="outline" disabled={disabled || !valid}>
        Select
      </Button>
    </form>
  );
}

function CreateBatchButton({
  selectedIds,
  name,
  onDone,
}: {
  selectedIds: string[];
  name: string;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [state, action, pending] = useActionState<PassportBatchState, FormData>(
    createPassportBatchAction,
    undefined,
  );
  // Toast once per result, then clear the selection so the next batch starts
  // clean. Keyed on the message so a repeat run with the same count toasts too.
  const handled = useRef<string | null>(null);
  const ok = state?.ok;
  const error = state?.error;
  useEffect(() => {
    if (ok && handled.current !== ok) {
      handled.current = ok;
      toast({ title: ok });
      onDone();
    }
    if (error) handled.current = null;
  }, [ok, error, toast, onDone]);

  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      {selectedIds.map((id) => (
        <input key={id} type="hidden" name="orderId" value={id} />
      ))}
      {name ? <input type="hidden" name="batchName" value={name} /> : null}
      <Button type="submit" size="sm" disabled={pending || selectedIds.length === 0}>
        <BoxesIcon />
        {pending
          ? "Batching…"
          : selectedIds.length === 0
            ? "Select orders first"
            : `Batch ${selectedIds.length} orders`}
      </Button>
      {error && (
        <span role="alert" className="w-full text-sm text-destructive">
          {error}
        </span>
      )}
    </form>
  );
}

function BatchCard({
  batch,
  isSuperadmin,
}: {
  batch: BatchRow;
  isSuperadmin: boolean;
}) {
  const { toast } = useToast();
  const [stateTarget, setStateTarget] = useState<string>("DRAFTING");
  const deleteFormRef = useRef<HTMLFormElement>(null);
  // The confirmation stays open until the delete answers. Comparing the action
  // state by identity closes it without an effect, and stops a stale failure
  // from wedging the dialog shut on the next attempt.
  const [deleteReview, setDeleteReview] = useState<{
    stateBefore?: PassportBatchState;
  } | null>(null);
  const [updateState, updateAction, updating] = useActionState<PassportBatchState, FormData>(
    updateBatchStateAction,
    undefined,
  );
  const [deleteState, deleteAction, deleting] = useActionState<PassportBatchState, FormData>(
    deletePassportBatchAction,
    undefined,
  );
  const [exportState, exportAction, exporting] = useActionState<
    { error?: string; ok?: string; csv?: string } | undefined,
    FormData
  >(exportBatchEmailsAction, undefined);

  // The export returns CSV text, which becomes a file client-side: no blob
  // endpoint, and recipient emails never land in server-rendered HTML.
  const csv = exportState?.csv;
  useEffect(() => {
    if (!csv) return;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${batch.name}-recipients.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast({
      title: "Emails downloaded.",
      description: `${batch.name} recipients as CSV.`,
    });
  }, [csv, batch.name, toast]);

  const deleteOpen = deleteReview !== null && deleteReview.stateBefore !== deleteState;

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{batch.name}</h2>
          <form ref={deleteFormRef} action={deleteAction} className="flex items-center gap-1">
            <input type="hidden" name="batchId" value={batch.id} />
            <span className="text-xs text-muted-foreground tabular-nums">
              {batch.orderCount} orders
            </span>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              disabled={deleting}
              aria-label={`Delete batch ${batch.name}`}
              onClick={() => setDeleteReview({ stateBefore: deleteState })}
            >
              <Trash2Icon />
            </Button>
          </form>
        </div>

        <form action={updateAction} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="batchId" value={batch.id} />
          <div className="space-y-1.5">
            <label
              htmlFor={`state-${batch.id}`}
              className="text-xs font-medium text-muted-foreground"
            >
              Move whole batch to
            </label>
            <select
              id={`state-${batch.id}`}
              name="currentState"
              value={stateTarget}
              onChange={(e) => setStateTarget(e.target.value)}
              className="h-8 rounded-lg border bg-background px-2 text-sm"
            >
              {ORDER_TRANSITIONS.filter((s) => isSuperadmin || s !== "CANCELLED").map((s) => (
                <option key={s} value={s}>
                  {STATE_LABEL[s] ?? s}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" size="sm" variant="outline" disabled={updating}>
            {updating ? "Updating…" : "Apply to batch"}
          </Button>
        </form>

        <form action={exportAction}>
          <input type="hidden" name="batchId" value={batch.id} />
          <Button type="submit" size="sm" variant="outline" disabled={exporting}>
            <DownloadIcon />
            {exporting ? "Building…" : "Download emails (CSV)"}
          </Button>
        </form>

        {updateState?.error && (
          <p role="alert" className="text-sm text-destructive">{updateState.error}</p>
        )}
        {updateState?.ok && (
          <p role="status" className="text-sm text-status-success-fg">{updateState.ok}</p>
        )}
        {deleteState?.error && (
          <p role="alert" className="text-sm text-destructive">{deleteState.error}</p>
        )}
        {exportState?.error && (
          <p role="alert" className="text-sm text-destructive">{exportState.error}</p>
        )}

        <ConfirmDialog
          open={deleteOpen}
          onOpenChange={(next) => setDeleteReview(next ? deleteReview : null)}
          title={`Delete ${batch.name}?`}
          description={
            <>
              Releases {batch.orderCount} order
              {batch.orderCount === 1 ? "" : "s"} back to the unfiled queue. The
              orders themselves are kept, and their state and tracking are
              untouched.
            </>
          }
          confirmLabel="Delete batch"
          pendingLabel="Deleting…"
          pending={deleting}
          destructive
          onConfirm={() => deleteFormRef.current?.requestSubmit()}
        />
      </CardContent>
    </Card>
  );
}

export default function BatchesClient({
  batches,
  orders,
  isSuperadmin,
}: {
  batches: BatchRow[];
  orders: OrderRow[];
  isSuperadmin: boolean;
}) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState("");
  // Free-form counts for the newest/oldest selectors, so an admin types the
  // number they actually mean rather than picking from fixed sizes.
  const [newestCount, setNewestCount] = useState("25");
  const [oldestCount, setOldestCount] = useState("25");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        (o.recipientName ?? "").toLowerCase().includes(q) ||
        (o.recipientEmail ?? "").toLowerCase().includes(q) ||
        o.id.toLowerCase().includes(q),
    );
  }, [orders, search]);

  const toggle = (id: string) =>
    setSelected((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );

  /**
   * Convenience selectors. Ticking orders one by one is the slow way to batch,
   * so the common shapes are one click: everything in view, the newest N, the
   * oldest N, or one state (batching "everything shipping" is the usual move).
   */
  const selectAll = () => setSelected(filtered.map((o) => o.id));

  const selectLatest = (count: number) => {
    // The picker is newest-first, so the newest N are the first N in view.
    const ids = filtered.slice(0, Math.max(0, count)).map((o) => o.id);
    setSelected((current) => [...new Set([...current, ...ids])]);
  };

  const selectOldest = (count: number) => {
    const ids = filtered.slice(-Math.max(0, count)).map((o) => o.id);
    setSelected((current) => [...new Set([...current, ...ids])]);
  };

  const selectByState = (state: string) =>
    setSelected((current) => [
      ...new Set([...current, ...filtered.filter((o) => o.currentState === state).map((o) => o.id)]),
    ]);

  const allSelected = filtered.length > 0 && filtered.every((o) => selected.includes(o.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      const inView = new Set(filtered.map((o) => o.id));
      setSelected((current) => current.filter((id) => !inView.has(id)));
    } else {
      selectAll();
    }
  };

  const stateCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of filtered) counts.set(o.currentState, (counts.get(o.currentState) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [filtered]);

  return (
    <>
      <PageHeader
        title="Batches"
        description={`Group passport orders into named batches, then move a whole batch through a state or export its recipients. ${batches.length} batch${batches.length === 1 ? "" : "es"}.`}
      />

      <Card>
        <CardContent className="flex flex-wrap items-end gap-2 pt-6">
          <div className="min-w-48 flex-1 space-y-1.5">
            <label htmlFor="batch-name" className="text-xs font-medium text-muted-foreground">
              Batch name
            </label>
            <Input
              id="batch-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder="leave blank for a random name"
            />
          </div>
          <CreateBatchButton
            selectedIds={selected}
            name={name}
            onDone={() => {
              setSelected([]);
              setName("");
            }}
          />
        </CardContent>
      </Card>

      {batches.length > 0 && (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          {batches.map((batch) => (
            <BatchCard key={batch.id} batch={batch} isSuperadmin={isSuperadmin} />
          ))}
        </div>
      )}

      <Card className="mt-6">
        <CardContent className="space-y-3 pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by name, email or order ID"
              aria-label="Filter orders"
              className="min-w-56 flex-1"
            />
            <span className="text-sm text-muted-foreground">
              {selected.length} selected
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelected([])}
              disabled={selected.length === 0}
            >
              Clear
            </Button>
          </div>
          {/* Bulk selection. Ticking rows one by one is the slow way to batch,
              so the shapes an admin actually wants are one click each. */}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Button
              variant="outline"
              size="sm"
              onClick={toggleSelectAll}
              disabled={filtered.length === 0}
              aria-pressed={allSelected}
            >
              {allSelected ? "Deselect all in view" : `Select all in view (${filtered.length})`}
            </Button>
            <NumberSelect
              label="Newest"
              value={newestCount}
              onChange={setNewestCount}
              onApply={selectLatest}
              disabled={filtered.length === 0}
            />
            <NumberSelect
              label="Oldest"
              value={oldestCount}
              onChange={setOldestCount}
              onApply={selectOldest}
              disabled={filtered.length === 0}
            />
            {stateCounts.map(([state, count]) => (
              <Button
                key={state}
                variant="outline"
                size="sm"
                onClick={() => selectByState(state)}
                title={`Select every order in view currently ${(STATE_LABEL[state] ?? state).toLowerCase()}`}
              >
                {STATE_LABEL[state] ?? state} ({count})
              </Button>
            ))}
          </div>
          <ul className="divide-y" role="list">
            {filtered.map((order) => (
              <li key={order.id} className="flex items-center gap-3 py-2">
                <input
                  type="checkbox"
                  checked={selected.includes(order.id)}
                  onChange={() => toggle(order.id)}
                  aria-label={`Select order ${order.id}`}
                  className="size-4"
                />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {/* `recipientName` is null below SUPERADMIN: the page's query
                      withholds it, so there is nothing to mask here. The email
                      below is the identifier the picker is actually sorted on. */}
                  {order.recipientName ?? "Name withheld"}{" "}
                  <span className="text-muted-foreground">{order.recipientEmail ?? ""}</span>
                </span>
                <StatusBadge variant={mapOrderStateToVariant(order.currentState)} />
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </>
  );
}