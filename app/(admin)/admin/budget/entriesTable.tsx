"use client";

import { useMemo, useState, useTransition } from "react";
import { ArrowUpRightIcon, MoreHorizontalIcon, ReceiptIcon, SearchIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/console/toaster";
import { budgetCategories, formatCents, type BudgetCategoryName } from "@/lib/budget";
import {
  deleteManualBudgetEntryAction,
  setBudgetCategoryAction,
  setBudgetEntryExcludedAction,
  type BudgetActionState,
} from "@/app/actions/budget";
import { categoryMeta } from "./categoryMeta";
import RemoveDialog from "./removeDialog";

export type EntryRow = {
  id: string;
  source: "HCB" | "MANUAL";
  memo: string;
  note: string | null;
  amountCents: number;
  category: BudgetCategoryName;
  occurredOn: string;
  pending: boolean;
  receiptMissing: boolean;
  hcbUrl: string | null;
  excluded: boolean;
  excludeReason: string | null;
};

type View = "all" | "out" | "in" | "attention" | "removed";

const categoryItems = budgetCategories.map((category) => ({ value: category, label: categoryMeta[category].label }));
const pageSize = 40;

function matchesView(entry: EntryRow, view: View): boolean {
  if (view === "removed") return entry.excluded;
  if (entry.excluded) return false;
  if (view === "out") return entry.amountCents < 0;
  if (view === "in") return entry.amountCents >= 0;
  if (view === "attention") return entry.category === "OTHER" || (entry.receiptMissing && entry.amountCents < 0);
  return true;
}

export default function EntriesTable({ entries }: { entries: EntryRow[] }) {
  const { toast } = useToast();
  const [view, setView] = useState<View>("all");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [removing, setRemoving] = useState<EntryRow | null>(null);
  const [pending, startTransition] = useTransition();

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter(
      (entry) =>
        matchesView(entry, view) &&
        (!needle || entry.memo.toLowerCase().includes(needle) || (entry.note ?? "").toLowerCase().includes(needle)),
    );
  }, [entries, view, query]);

  const run = (action: () => Promise<BudgetActionState>, after?: () => void) =>
    startTransition(async () => {
      const result = await action();
      if (result.error) toast({ title: "Could not update", description: result.error, tone: "danger" });
      else toast({ title: result.ok ?? "Done" });
      after?.();
    });

  const counts = {
    attention: entries.filter((entry) => matchesView(entry, "attention")).length,
    removed: entries.filter((entry) => entry.excluded).length,
  };

  return (
    <Card>
      <CardHeader className="gap-4">
        <div>
          <CardTitle className="font-departure text-base text-amber-500">ledger</CardTitle>
          <CardDescription>
            HCB transactions sync in automatically; manual entries cover the rest. Changing a category sticks across syncs.
          </CardDescription>
        </div>
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <Tabs value={view} onValueChange={(value) => { setView(value as View); setLimit(pageSize); }}>
            <TabsList>
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="out">Out</TabsTrigger>
              <TabsTrigger value="in">In</TabsTrigger>
              <TabsTrigger value="attention">Needs attention{counts.attention > 0 && ` · ${counts.attention}`}</TabsTrigger>
              <TabsTrigger value="removed">Removed{counts.removed > 0 && ` · ${counts.removed}`}</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative md:w-64">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search memo" className="pl-8" aria-label="Search entries" />
          </div>
        </div>
      </CardHeader>
      <CardContent className="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Date</TableHead>
              <TableHead>Memo</TableHead>
              <TableHead className="w-44">Category</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="w-10 pr-4" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  Nothing here.
                </TableCell>
              </TableRow>
            )}
            {visible.slice(0, limit).map((entry) => (
              <TableRow key={entry.id} className={entry.excluded ? "opacity-50" : undefined}>
                <TableCell className="pl-4 font-departure text-xs whitespace-nowrap text-muted-foreground">{entry.occurredOn}</TableCell>
                <TableCell className="max-w-md">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`truncate ${entry.excluded ? "line-through" : ""}`}>{entry.memo}</span>
                    {entry.source === "MANUAL" && <Badge variant="outline">manual</Badge>}
                    {entry.pending && <Badge variant="secondary">pending</Badge>}
                    {entry.receiptMissing && entry.amountCents < 0 && (
                      <Badge variant="destructive">
                        <ReceiptIcon /> no receipt
                      </Badge>
                    )}
                  </div>
                  {(entry.note || entry.excludeReason) && (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {entry.excluded ? `removed: ${entry.excludeReason}` : entry.note}
                    </p>
                  )}
                </TableCell>
                <TableCell>
                  <Select
                    items={categoryItems}
                    value={entry.category}
                    disabled={pending || entry.excluded}
                    onValueChange={(value) => value && run(() => setBudgetCategoryAction(entry.id, value))}
                  >
                    <SelectTrigger size="sm" className="w-40" aria-label={`Category for ${entry.memo}`}>
                      <span aria-hidden="true" className={`size-2 rounded-sm ${categoryMeta[entry.category].dot}`} />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {categoryItems.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell
                  className={`text-right font-departure tabular-nums ${entry.amountCents >= 0 ? "text-emerald-500" : ""}`}
                >
                  {formatCents(entry.amountCents, { sign: true })}
                </TableCell>
                <TableCell className="pr-4">
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${entry.memo}`} />}>
                      <MoreHorizontalIcon />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {entry.hcbUrl && (
                        <DropdownMenuItem render={<a href={entry.hcbUrl} target="_blank" rel="noreferrer" />}>
                          Open in HCB <ArrowUpRightIcon />
                        </DropdownMenuItem>
                      )}
                      {entry.excluded ? (
                        <DropdownMenuItem onClick={() => run(() => setBudgetEntryExcludedAction(entry.id, false))}>
                          Restore to totals
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onClick={() => setRemoving(entry)}>Remove from totals</DropdownMenuItem>
                      )}
                      {entry.source === "MANUAL" && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => {
                              if (window.confirm(`Delete "${entry.memo}" for good?`)) {
                                run(() => deleteManualBudgetEntryAction(entry.id));
                              }
                            }}
                          >
                            Delete entry
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {visible.length > limit && (
          <div className="flex justify-center pt-4">
            <Button variant="outline" size="sm" onClick={() => setLimit((current) => current + pageSize)}>
              Show {Math.min(pageSize, visible.length - limit)} more
            </Button>
          </div>
        )}
      </CardContent>
      <RemoveDialog
        target={removing && { title: removing.memo, detail: formatCents(removing.amountCents, { sign: true }) }}
        pending={pending}
        onClose={() => setRemoving(null)}
        onConfirm={(reason) => {
          const target = removing;
          if (target) run(() => setBudgetEntryExcludedAction(target.id, true, reason), () => setRemoving(null));
        }}
      />
    </Card>
  );
}
