import "./budget.css";
import { requireSuperadminPage } from "@/lib/guards";
import { hcbOrgSlug, hcbOrgUrl } from "@/lib/hcb";
import { budgetRates, savingsPerHourCents, weeklyFlow, type BudgetCategoryName } from "@/lib/budget";
import { loadBudgetOverview } from "@/lib/services/budget.service";
import { loadStampOverview } from "@/lib/services/budgetStamps.service";
import { budgetChannelId } from "@/lib/services/budgetReminder.service";
import BudgetToolbar from "./budgetToolbar";
import StatTiles from "./statTiles";
import AllocationCard from "./allocationCard";
import CashFlowCard from "./cashFlowCard";
import CashPositionCard from "./cashPositionCard";
import StampsCard from "./stampsCard";
import ShopCard from "./shopCard";
import CategoryCard from "./categoryCard";
import EntriesTable, { type EntryRow } from "./entriesTable";
import OrdersTable from "./ordersTable";

export const metadata = { title: "Budget" };

export default async function AdminBudgetPage() {
  await requireSuperadminPage();
  const overview = await loadBudgetOverview();
  const { state, summary } = overview;
  const stampOverview = await loadStampOverview(summary.shippedHours, summary.zineHours);

  const entries: EntryRow[] = overview.entries.map((entry) => ({
    id: entry.id,
    source: entry.source,
    memo: entry.memo,
    note: entry.note,
    amountCents: entry.amountCents,
    category: entry.category as BudgetCategoryName,
    occurredOn: entry.occurredOn.toISOString().slice(0, 10),
    pending: entry.pending,
    receiptMissing: entry.receiptMissing,
    hcbUrl: entry.hcbUrl,
    excluded: entry.excludedAt !== null,
    excludeReason: entry.excludeReason,
  }));

  const flow = weeklyFlow(
    overview.entries.map((entry) => ({
      amountCents: entry.amountCents,
      category: entry.category as BudgetCategoryName,
      excluded: entry.excludedAt !== null,
      occurredOn: entry.occurredOn,
    })),
  );

  const live = entries.filter((entry) => !entry.excluded);
  const overpaid = overview.orderRows.filter((order) => order.overpaid && !order.excluded);
  const attention = {
    missingReceipts: live.filter((entry) => entry.receiptMissing && entry.amountCents < 0).length,
    uncategorized: live.filter((entry) => entry.category === "OTHER").length,
    overpaidOrders: overpaid.length,
    overpaidCents: overpaid.reduce((sum, order) => sum + order.valueCents, 0),
  };

  const hcbConnected = hcbOrgSlug() !== null;
  const balanceCents = hcbConnected ? (state?.hcbBalanceCents ?? null) : null;
  const fromUnified = state?.airtableHours != null;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
      <BudgetToolbar
        hcbUrl={hcbOrgUrl()}
        hcbSyncedAt={state?.hcbSyncedAt?.toISOString() ?? null}
        hcbError={state?.hcbError ?? null}
        airtableSyncedAt={state?.airtableSyncedAt?.toISOString() ?? null}
        airtableError={state?.airtableError ?? null}
        slackReady={Boolean(process.env.SLACK_BOT_TOKEN?.trim() && budgetChannelId())}
        attention={attention}
      />

      <StatTiles
        summary={summary}
        hcbConnected={hcbConnected}
        balanceCents={balanceCents}
        totalRaisedCents={state?.hcbTotalRaisedCents ?? null}
        hoursSource={fromUnified ? "Unified" : "Embassy DB"}
        shippedProjects={fromUnified ? (state?.airtableRecords ?? 0) : overview.database.submissions}
        databaseHours={overview.database.hours}
        databaseProjects={overview.database.submissions}
      />

      <div className="grid gap-4 lg:grid-cols-5">
        <AllocationCard
          className="lg:col-span-3"
          summary={summary}
          rates={{ ...budgetRates, savingsPerHourCents }}
        />
        <CategoryCard className="lg:col-span-2" summary={summary} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <CashPositionCard
          className="lg:col-span-2"
          summary={summary}
          balanceCents={balanceCents}
          walletHolders={overview.walletHolders}
        />
        <CashFlowCard className="lg:col-span-3" flow={flow} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <StampsCard className="lg:col-span-3" overview={stampOverview} />
        <ShopCard className="lg:col-span-2" shop={stampOverview.shop} />
      </div>

      <EntriesTable entries={entries} />

      <OrdersTable orders={overview.orderRows} />
    </div>
  );
}
