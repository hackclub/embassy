"use client";

import { useActionState, useState } from "react";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/console/toaster";
import { budgetCategories } from "@/lib/budget";
import { addBudgetEntryAction, type BudgetActionState } from "@/app/actions/budget";
import { categoryMeta } from "./categoryMeta";

const categoryItems = budgetCategories.map((category) => ({ value: category, label: categoryMeta[category].label }));
const directionItems = [
  { value: "out", label: "Money out" },
  { value: "in", label: "Money in" },
];

export default function AddEntryDialog() {
  const [open, setOpen] = useState(false);
  const { toast } = useToast();
  const [state, formAction, pending] = useActionState<BudgetActionState, FormData>(
    async (previous, formData) => {
      const result = await addBudgetEntryAction(previous, formData);
      if (result.ok) {
        toast({ title: result.ok });
        setOpen(false);
      }
      return result;
    },
    {},
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" />}>
        <PlusIcon />
        Add entry
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add an expense or income</DialogTitle>
          <DialogDescription>
            For anything that does not come through HCB: postage paid out of pocket, a fine, a sponsor payment.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="budgetMemo">What was it</Label>
            <Input id="budgetMemo" name="memo" placeholder="Stickers reprint" required maxLength={200} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="budgetAmount">Amount (USD)</Label>
              <Input id="budgetAmount" name="amount" inputMode="decimal" placeholder="42.00" required />
            </div>
            <div className="grid gap-2">
              <Label>Direction</Label>
              <Select name="direction" items={directionItems} defaultValue="out">
                <SelectTrigger className="w-full" aria-label="Direction">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {directionItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>Category</Label>
              <Select name="category" items={categoryItems} defaultValue="EXTERNAL">
                <SelectTrigger className="w-full" aria-label="Category">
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
            </div>
            <div className="grid gap-2">
              <Label htmlFor="budgetDate">Date</Label>
              <Input
                id="budgetDate"
                name="occurredOn"
                type="date"
                required
                defaultValue={new Date().toISOString().slice(0, 10)}
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="budgetNote">Note</Label>
            <Textarea id="budgetNote" name="note" rows={2} maxLength={500} placeholder="Optional" />
          </div>
          {state.error && <p className="text-sm text-destructive">{state.error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save entry"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
