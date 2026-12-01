import Link from 'next/link';
import { requireAdminPage } from '@/lib/guards';
import { prisma } from '@/lib/prisma';
import { hasPIIAccess } from '@/lib/org';
import { nameSelectFor, slackNamesFor, viewerName } from '@/lib/viewerNames';
import {
	formatHours,
	isJournalReviewEnabled,
	journalReviewTabs,
	journalReviewTabWhere,
	type JournalReviewTab
} from '@/lib/journalReview';
import { BookOpenCheckIcon, ClockIcon, FlagIcon, InboxIcon, UsersIcon } from 'lucide-react';
import PageHeader from '@/components/console/page-header';
import EmptyState from '@/components/console/EmptyState';
import MetricTile from '@/components/console/MetricTile';
import { StatusPill } from '@/components/console/status-pill';
import { Card, CardContent } from '@/components/ui/card';
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow
} from '@/components/ui/table';
import { reviewStage } from './reviewStage';

const pageSize = 100;

const tabLabels: Record<JournalReviewTab, string> = {
	toReview: 'To review',
	decided: 'Decided'
};

const emptyMessages: Record<JournalReviewTab, string> = {
	toReview: 'Nothing is waiting on a reviewer.',
	decided: 'No journal review has been decided yet.'
};

function waitingFor(since: Date): string {
	const hours = Math.floor((Date.now() - since.getTime()) / 3_600_000);
	if (hours < 1) return 'under an hour';
	if (hours < 48) return `${hours}h`;
	return `${Math.floor(hours / 24)}d`;
}

export default async function JournalReviewsPage({
	searchParams
}: {
	searchParams: Promise<{ tab?: string }>;
}) {
	const actor = await requireAdminPage();
	const canViewNames = hasPIIAccess(actor.role);
	const { tab: rawTab } = await searchParams;
	const tab = journalReviewTabs.find((candidate) => candidate === rawTab) ?? 'toReview';
	const reviewOn = isJournalReviewEnabled();

	const [rows, ...counts] = await Promise.all([
		prisma.submission.findMany({
			where: journalReviewTabWhere(tab),
			orderBy: tab === 'decided' ? { reviewedAt: 'desc' } : { createdAt: 'asc' },
			take: pageSize,
			select: {
				id: true,
				title: true,
				status: true,
				createdAt: true,
				reviewedAt: true,
				journalHours: true,
				ariApprovedHours: true,
				ariDecision: true,
				creditsAwarded: true,
				unifiedAirtableRecordId: true,
				unifiedError: true,
				user: { select: nameSelectFor(canViewNames) },
				project: { select: { title: true, flaggedAt: true } },
				_count: { select: { teammates: true } }
			}
		}),
		...journalReviewTabs.map((candidate) =>
			prisma.submission.count({ where: journalReviewTabWhere(candidate) })
		)
	]);
	const slackNames = await slackNamesFor(rows.map((row) => row.user.slackId));

	const countByTab = Object.fromEntries(
		journalReviewTabs.map((candidate, index) => [candidate, counts[index] ?? 0])
	) as Record<JournalReviewTab, number>;

	return (
		<div className="space-y-6">
			<PageHeader
				title="Journal reviews"
				description="Hardware shipped on a journal alone, with no Hackatime. Approve the hours here; an approval pays the credits and hands the project to Unified."
			/>

			<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
				<MetricTile
					label="To review"
					value={countByTab.toReview}
					icon={InboxIcon}
					tone={countByTab.toReview > 0 ? 'warning' : 'default'}
				/>
				<MetricTile label="Decided" value={countByTab.decided} icon={BookOpenCheckIcon} />
				<MetricTile
					label="Hours reported in view"
					value={formatHours(rows.reduce((total, row) => total + (row.journalHours ?? 0), 0))}
					hint={`${rows.length} shown`}
					icon={ClockIcon}
				/>
				<MetricTile
					label="Team ships in view"
					value={rows.filter((row) => row._count.teammates > 0).length}
					hint={`${rows.filter((row) => row.project?.flaggedAt).length} flagged`}
					icon={rows.some((row) => row.project?.flaggedAt) ? FlagIcon : UsersIcon}
				/>
			</div>

			{!reviewOn && (
				<EmptyState
					className="py-8"
					icon={BookOpenCheckIcon}
					title="Journal review is off"
					description={
						<>
							Set <code className="font-mono text-xs">FEATURE_JOURNAL_REVIEW=true</code> to turn it
							on. While it is off, journal-only ships go to Ari as before and decisions here are
							disabled.
						</>
					}
				>
					<ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
						<li>A maker ships hardware on a journal alone, with no Hackatime.</li>
						<li>A reviewer approves the hours here, and an approval pays the credits.</li>
						<li>The approved project is handed to Unified.</li>
					</ol>
				</EmptyState>
			)}

			<nav aria-label="Review stage" className="flex flex-wrap gap-2 border-b border-govuk-border">
				{journalReviewTabs.map((candidate) => (
					<Link
						key={candidate}
						href={candidate === 'toReview' ? '/admin/journals' : `/admin/journals?tab=${candidate}`}
						aria-current={candidate === tab ? 'page' : undefined}
						className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
							candidate === tab
								? 'border-govuk-black text-govuk-black'
								: 'border-transparent text-muted-foreground hover:text-govuk-black'
						}`}
					>
						{tabLabels[candidate]}{' '}
						<span className="tabular-nums text-muted-foreground">{countByTab[candidate]}</span>
					</Link>
				))}
			</nav>

			<Card>
				<CardContent>
					{rows.length === 0 ? (
						<p className="py-6 text-center text-sm text-muted-foreground">{emptyMessages[tab]}</p>
					) : (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Project</TableHead>
									<TableHead>Maker</TableHead>
									<TableHead className="text-right">Reported</TableHead>
									<TableHead className="text-right">Approved</TableHead>
									<TableHead>{tab === 'decided' ? 'Decided' : 'Waiting'}</TableHead>
									<TableHead>Stage</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{rows.map((row) => {
									const stage = reviewStage(row);
									return (
										<TableRow key={row.id}>
											<TableCell className="max-w-xs">
												<Link
													href={`/admin/journals/${row.id}`}
													className="font-medium text-govuk-blue underline underline-offset-2"
												>
													{row.project?.title ?? row.title}
												</Link>
												<div className="text-xs text-muted-foreground">
													{row._count.teammates > 0
														? `Team of ${row._count.teammates + 1}`
														: 'Solo'}
													{row.project?.flaggedAt ? ' · flagged' : ''}
												</div>
											</TableCell>
											<TableCell>
												{viewerName(row.user, slackNames, canViewNames, 'Unnamed')}
												<div className="font-mono text-xs text-muted-foreground">
													{row.user.slackId ?? 'no Slack'}
												</div>
											</TableCell>
											<TableCell className="text-right tabular-nums">
												{formatHours(row.journalHours)}
											</TableCell>
											<TableCell className="text-right tabular-nums">
												{row.ariApprovedHours == null || row.status === 'SUBMITTED'
													? '—'
													: formatHours(row.ariApprovedHours)}
											</TableCell>
											<TableCell className="tabular-nums">
												{tab === 'decided' && row.reviewedAt
													? row.reviewedAt.toLocaleDateString('en-GB')
													: waitingFor(row.createdAt)}
											</TableCell>
											<TableCell>
												<StatusPill tone={stage.tone}>{stage.label}</StatusPill>
											</TableCell>
										</TableRow>
									);
								})}
							</TableBody>
						</Table>
					)}
				</CardContent>
			</Card>
		</div>
	);
}
