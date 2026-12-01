import type { BudgetCategoryName } from "@/lib/budget";

export const categoryMeta: Record<BudgetCategoryName, { label: string; dot: string; bar: string; stroke: string }> = {
  INCOME: { label: "Income", dot: "bg-emerald-500", bar: "bg-emerald-500", stroke: "stroke-emerald-500" },
  FULFILLMENT: { label: "Fulfillment", dot: "bg-sky-500", bar: "bg-sky-500", stroke: "stroke-sky-500" },
  EXTERNAL: { label: "External", dot: "bg-violet-500", bar: "bg-violet-500", stroke: "stroke-violet-500" },
  FINE: { label: "Fine", dot: "bg-rose-500", bar: "bg-rose-500", stroke: "stroke-rose-500" },
  TRANSFER: { label: "Transfer", dot: "bg-zinc-400", bar: "bg-zinc-400", stroke: "stroke-zinc-400" },
  OTHER: { label: "Uncategorized", dot: "bg-amber-500", bar: "bg-amber-500", stroke: "stroke-amber-500" },
};
