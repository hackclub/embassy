import { requireAdminPage } from "@/lib/guards";
import { loadUserAnalytics } from "@/lib/services/userAnalytics.service";
import { formatCount, percentLabel } from "@/lib/analytics";
import PageHeader from "@/components/console/page-header";
import BreakdownCard from "../breakdownCard";
import CohortCard from "./cohortCard";
import RowsCard from "../rowsCard";

export const metadata = { title: "User analytics" };

export default async function AdminUserAnalyticsPage() {
	await requireAdminPage();
	const snapshot = await loadUserAnalytics();
	const { participants, reachability, credits, streaks } = snapshot;

	return (
		<div className="space-y-6">
			<PageHeader
				className="mb-0"
				backHref="/admin/analytics"
				backLabel="Analytics"
				title="User analytics"
				description={`How the ${formatCount(
					participants
				)} people with a participant account are spread and how many come back. Counts only, nobody is identified.`}
			/>
			<div className="grid gap-4 lg:grid-cols-3">
				<div className="lg:col-span-2">
					<CohortCard
						cohorts={snapshot.cohorts}
						activityWindowDays={snapshot.activityWindowDays}
					/>
				</div>
				<RowsCard
					title="Reachability"
					description="Whether we can actually get a message to someone."
					rows={[
						{
							label: "Slack linked",
							value: formatCount(reachability.slackLinked),
							hint: `${percentLabel(reachability.slackLinked, participants)} of participants`
						},
						{
							label: "In the community channel",
							value: formatCount(reachability.channelJoined),
							hint: `${percentLabel(reachability.channelJoined, participants)} joined`
						},
						{
							label: "DMs turned off",
							value: formatCount(reachability.dmsOff),
							hint: "asked us not to message them"
						},
						{
							label: "Unreachable",
							value: formatCount(reachability.unreachable),
							hint: "Slack delivery failed"
						},
						{
							label: "No Slack at all",
							value: formatCount(reachability.notLinked),
							hint: "signed up without connecting Slack"
						}
					]}
				/>
			</div>
			<div className="grid gap-4 lg:grid-cols-2">
				<BreakdownCard
					title="Credit balance"
					description={`${formatCount(
						credits.total
					)} credits held across ${formatCount(
						credits.holders
					)} accounts, bucketed by size.`}
					entries={credits.buckets}
					tone="bg-amber-500"
				/>
			</div>
			<RowsCard
				title="Streaks and stamps"
				description="Proof, stamps and freezes show who is still coming back."
				rows={[
					{
						label: "Accounts with stamps",
						value: formatCount(streaks.stampHolders),
						hint: `${percentLabel(streaks.stampHolders, participants)} of participants`
					},
					{
						label: "Stamps held",
						value: formatCount(streaks.stampBalance),
						hint: "sum of every stamp balance"
					},
					{
						label: "Used a streak freeze",
						value: formatCount(streaks.frozenUsers),
						hint: "at least one freeze in total"
					},
					{
						label: "Streak celebrations",
						value: formatCount(streaks.celebrations),
						hint: "posted in the last 30 days"
					}
				]}
			/>
		</div>
	);
}
