import Link from "next/link";
import { formatCount } from "@/lib/analytics";
import { requireAdminPage } from "@/lib/guards";
import { orgScopeForActor } from "@/lib/org";
import { loadAnalytics } from "@/lib/services/analytics.service";
import { loadTraffic } from "@/lib/services/traffic.service";
import { describeShopConversion } from "@/lib/services/trafficSnapshot";
import PageHeader from "@/components/console/page-header";
import { Button } from "@/components/ui/button";
import StatTiles from "./statTiles";
import CompareChart from "./compareChart";
import WeekCompareCard from "./weekCompareCard";
import WeekdayCard from "./weekdayCard";
import FunnelCard from "./funnelCard";
import BreakdownCard from "./breakdownCard";
import ReviewCard from "./reviewCard";
import RowsCard from "./rowsCard";

export const metadata = { title: "Analytics" };

export default async function AdminAnalyticsPage() {
	const user = await requireAdminPage();
	const scope = await orgScopeForActor(user);
	const [snapshot, traffic] = await Promise.all([loadAnalytics(scope), loadTraffic()]);

	return (
		<div className="space-y-6">
			<PageHeader
				className="mb-0"
				title="Analytics"
				description={`Totals and rates for the last ${snapshot.windowDays} days${
					scope === null ? " across the whole program" : " for the organisations you belong to"
				}. Nobody is identified on this page.`}
				actions={
					<Button variant="outline" size="sm" render={<Link href="/admin/analytics/users" />}>
						User analytics
					</Button>
				}
			/>
			<StatTiles snapshot={snapshot} />
			<CompareChart
				title="Program activity compared"
				series={snapshot.series}
				windowDays={snapshot.windowDays}
			/>
			<div className="grid gap-4 lg:grid-cols-2">
				<WeekCompareCard series={snapshot.series} />
				<WeekdayCard series={snapshot.series} windowDays={snapshot.windowDays} />
			</div>
			<div className="grid gap-4 lg:grid-cols-2">
				<FunnelCard steps={snapshot.funnel} />
				<ReviewCard snapshot={snapshot} />
			</div>
			<div className="grid gap-4 lg:grid-cols-2">
				<RowsCard
					title="Traffic"
					description={`Page views recorded by the visit beacon over the last ${
						traffic.windowDays
					} days.`}
					rows={[
						{
							label: "People visiting",
							value: formatCount(traffic.visitorsInWindow),
							hint: `${formatCount(traffic.visitorsRecently)} in the last ${traffic.recentDays} days`
						},
						{
							label: "Page views",
							value: formatCount(traffic.viewsInWindow),
							hint: `${formatCount(traffic.viewsRecently)} in the last ${traffic.recentDays} days`
						},
						{
							label: "Shop views",
							value: formatCount(traffic.shopViews),
							hint: `${formatCount(traffic.shopVisitors)} people opened the shop`
						},
						{
							label: "Shop orders",
							value: formatCount(traffic.ordersFromShop),
							hint: `${formatCount(traffic.fulfilledFromShop)} already sent to them`
						}
					]}
				/>
				<CompareChart
					title="Visits"
					series={[
						{ key: "views", label: "Page views", points: traffic.series.views },
						{ key: "visitors", label: "Visitors", points: traffic.series.visitors }
					]}
					windowDays={traffic.windowDays}
				/>
			</div>
			<div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3 lg:[&>*:last-child]:col-span-2 xl:[&>*:last-child]:col-span-3">
				<FunnelCard
					steps={traffic.funnel}
					title="Site to shop to shipped"
					description={`${describeShopConversion(
						traffic
					)} Each bar is a share of everyone who visited, the right column is the drop from the step above.`}
				/>
				<BreakdownCard
					title="Most visited pages"
					description="Where the page views land. Paths, not people."
					entries={traffic.pages}
					tone="bg-sky-500"
					emptyMessage="No visits recorded yet."
				/>
				<BreakdownCard
					title="Submissions by status"
					description="Where every submission sits right now."
					entries={snapshot.submissionStatuses}
					tone="bg-emerald-500"
					emptyMessage="No submissions yet."
				/>
				<BreakdownCard
					title="Passport orders by stage"
					description={`${snapshot.orders.total} orders, ${
						snapshot.orders.shipped
					} shipped or delivered.`}
					entries={snapshot.orderStates}
					tone="bg-violet-500"
					emptyMessage="No passport orders yet."
				/>
				<BreakdownCard
					title="Shop orders"
					description="Redemptions by fulfilment status."
					entries={snapshot.shopStatuses}
					tone="bg-amber-500"
					emptyMessage="Nobody has spent credits on the shop yet."
				/>
				<BreakdownCard
					title="How people found us"
					description="Self-reported at signup, blank when skipped."
					entries={snapshot.discoverySources}
					tone="bg-sky-500"
					emptyMessage="Nobody has answered yet."
				/>
				<BreakdownCard
					title="Accounts by role"
					description="Everyone with an account, including staff."
					entries={snapshot.roles}
					tone="bg-zinc-500"
				/>
			</div>
		</div>
	);
}
