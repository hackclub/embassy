import { entriesOfShip, shipsForJournal } from '@/lib/journalWindow';
import { reviewedLinks } from '@/lib/shipLinks';
import { notFound } from 'next/navigation';
import { requireAdminPage } from '@/lib/guards';
import { prisma } from '@/lib/prisma';
import { hasPIIAccess } from '@/lib/org';
import { nameSelectFor, slackNamesFor, viewerName } from '@/lib/viewerNames';
import { CREDITS_PER_HOUR } from '@/lib/constants';
import { formatHours, isJournalReviewEnabled, journalReviewScope } from '@/lib/journalReview';
import { entrySeconds } from '@/lib/entry-seconds';
import { resolvePublicImageUrl } from '@/lib/r2-public-url';
import PageHeader from '@/components/console/page-header';
import { StatusPill } from '@/components/console/status-pill';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import JournalDecisionForm from '../JournalDecisionForm';
import JournalMarkdown from '../JournalMarkdown';
import { reviewStage } from '../reviewStage';
import ReviewStatusCard from './ReviewStatusCard';

const entryLimit = 50;

function formatDuration(seconds: number): string {
	const minutes = Math.round(seconds / 60);
	return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-govuk-border py-2 last:border-b-0">
			<dt className="text-sm text-muted-foreground">{label}</dt>
			<dd className="max-w-md min-w-0 text-right text-sm font-medium break-words">{children}</dd>
		</div>
	);
}

function OutboundLink({ href }: { href: string | null }) {
	if (!href) return <span className="text-muted-foreground">Not set</span>;
	return (
		<a
			href={href}
			target="_blank"
			rel="noopener noreferrer"
			className="text-govuk-blue underline underline-offset-2"
		>
			{href}
		</a>
	);
}

export default async function JournalReviewPage({ params }: { params: Promise<{ id: string }> }) {
	const actor = await requireAdminPage();
	const canViewNames = hasPIIAccess(actor.role);
	const { id } = await params;

	const submission = await prisma.submission.findFirst({
		where: { id, ...journalReviewScope },
		include: {
			user: { select: { id: true, ...nameSelectFor(canViewNames) } },
			reviewer: { select: nameSelectFor(canViewNames) },
			project: {
				select: {
					id: true,
					title: true,
					description: true,
					githubUrl: true,
					demoUrl: true,
					thumbnailUrl: true,
					aiDeclaration: true,
					flaggedAt: true,
					flaggedReason: true
				}
			},
			teammates: {
				orderBy: { userId: 'asc' },
				select: {
					id: true,
					status: true,
					ariApprovedHours: true,
					creditsAwarded: true,
					user: { select: nameSelectFor(canViewNames) }
				}
			}
		}
	});
	if (!submission) notFound();

	const [written, priorSubmissions] = await Promise.all([
		submission.projectId
			? prisma.journalEntry.findMany({
					where: {
						projectId: submission.projectId,
						userId: submission.userId,
						createdAt: { lte: submission.createdAt }
					},
					orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
					select: {
						id: true,
						title: true,
						content: true,
						entryDate: true,
						createdAt: true,
						imageUrls: true,
						unrecordedSeconds: true,
						lapses: {
							where: { createdAt: { lte: submission.createdAt } },
							orderBy: { createdAt: 'asc' },
							select: { id: true, name: true, durationSeconds: true, lapseTimelapseId: true }
						}
					}
				})
			: [],
		prisma.submission.count({
			where: { userId: submission.userId, status: 'ACCEPTED', id: { not: submission.id } }
		})
	]);

	const ships = submission.projectId
		? await shipsForJournal(prisma, submission.userId, submission.projectId)
		: [];
	const shipped = entriesOfShip(written, ships, submission.id);
	const unclearIds = new Set(shipped.unclear.map((entry) => entry.id));
	const entries = written
		.filter((entry) => shipped.counted.includes(entry) || unclearIds.has(entry.id))
		.slice(0, entryLimit);

	const slackNames = await slackNamesFor([
		submission.user.slackId,
		submission.reviewer?.slackId,
		...submission.teammates.map((teammate) => teammate.user.slackId)
	]);
	const makerName = viewerName(submission.user, slackNames, canViewNames, 'an unnamed maker');
	const project = submission.project;
	const links = reviewedLinks(submission, project);
	const title = project?.title ?? submission.title;
	const stage = reviewStage(submission);
	const thumbnailUrl = resolvePublicImageUrl(links.thumbnailUrl);
	const awaitingDecision = submission.status === 'SUBMITTED';

	return (
		<div className="space-y-6">
			<PageHeader
				title={title}
				description={`Journal review for ${makerName}`}
				backHref="/admin/journals"
				backLabel="All journal reviews"
				actions={<StatusPill tone={stage.tone}>{stage.label}</StatusPill>}
			/>

			<div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
				<div className="space-y-4 lg:col-span-7">
					<Card>
						<CardHeader>
							<CardTitle>Project</CardTitle>
						</CardHeader>
						<CardContent>
							<p className="mb-4 text-sm whitespace-pre-wrap">
								{submission.description ?? project?.description ?? 'No description.'}
							</p>
							{thumbnailUrl && (
								// eslint-disable-next-line @next/next/no-img-element
								<img
									src={thumbnailUrl}
									alt=""
									className="mb-4 max-h-56 rounded border border-govuk-border"
								/>
							)}
							<dl>
								<Fact label="Maker">
									{makerName}
									{submission.user.slackId ? ` (${submission.user.slackId})` : ''}
								</Fact>
								<Fact label="Accepted projects before this">{priorSubmissions}</Fact>
								<Fact label="Code">
									<OutboundLink href={project?.githubUrl ?? null} />
								</Fact>
								<Fact label="Demo">
									<OutboundLink href={links.demoUrl} />
								</Fact>
								<Fact label="Journal source">
									<OutboundLink href={submission.journalUrl} />
								</Fact>
								<Fact label="Shipped">{submission.createdAt.toLocaleString('en-GB')}</Fact>
								<Fact label="AI declaration">{project?.aiDeclaration ?? 'None given'}</Fact>
							</dl>
							{project?.flaggedAt && (
								<p className="mt-3 text-sm text-destructive">
									Flagged{project.flaggedReason ? `: ${project.flaggedReason}` : ''}. Clear the flag
									before deciding.
								</p>
							)}
							{submission.noteForReviewer && (
								<div className="mt-4 border-l-4 border-govuk-border pl-3">
									<p className="text-xs font-medium text-muted-foreground">Note from the maker</p>
									<p className="text-sm whitespace-pre-wrap">{submission.noteForReviewer}</p>
								</div>
							)}
						</CardContent>
					</Card>

					<Card>
						<CardHeader>
							<CardTitle>
								journal.md · {formatHours(submission.journalHours)} reported
							</CardTitle>
						</CardHeader>
						<CardContent>
							<p className="mb-3 text-xs text-muted-foreground">
								Snapshot taken at submission
								{submission.journalFetchedAt
									? ` on ${submission.journalFetchedAt.toLocaleString('en-GB')}`
									: ''}
								. Later edits to the file are not shown here, so compare against the source if the
								hours look off.
							</p>
							<div className="max-h-[70vh] overflow-y-auto rounded border border-govuk-border p-4">
								<JournalMarkdown markdown={submission.journalMarkdown ?? ''} />
							</div>
						</CardContent>
					</Card>

					{entries.length > 0 && (
						<Card>
							<CardHeader>
								<CardTitle>Embassy journal entries ({entries.length})</CardTitle>
								{unclearIds.size > 0 && (
									<CardDescription>
										{unclearIds.size} may already be counted on an earlier ship. Check before approving.
									</CardDescription>
								)}
							</CardHeader>
							<CardContent>
								<ol role="list" className="divide-y">
									{entries.map((entry) => (
										<li key={entry.id} className="space-y-1 py-3 text-sm">
											<div className="flex flex-wrap items-baseline justify-between gap-2">
												<span className="min-w-0 font-semibold break-words">{entry.title}</span>
												<span className="text-xs text-muted-foreground">
													{entry.entryDate.toLocaleDateString('en-GB')}
												</span>
											</div>
											<p className="whitespace-pre-wrap">{entry.content}</p>
											{(entry.lapses.length > 0 || entry.unrecordedSeconds > 0) && (
												<div className="space-y-1 rounded border border-govuk-border p-2">
													<p className="text-xs font-medium text-muted-foreground">
														Journal time {formatDuration(entrySeconds(entry))}
													</p>
													{entry.lapses.length > 0 && (
														<ul role="list" className="text-xs">
															{entry.lapses.map((clip) => (
																<li key={clip.id}>
																	Lapse: {clip.name || 'Untitled timelapse'} (
																	{formatDuration(clip.durationSeconds)})
																</li>
															))}
														</ul>
													)}
													{entry.unrecordedSeconds > 0 && (
														<p className="text-xs">
															Not recorded on Lapse: {formatDuration(entry.unrecordedSeconds)}. The
															maker says this time has no timelapse, so cut it if it is not backed by
															the journal.
														</p>
													)}
												</div>
											)}
											{entry.imageUrls.length > 0 && (
												<ul role="list" className="flex flex-wrap gap-2 pt-1">
													{entry.imageUrls.map((image) => {
														const source = resolvePublicImageUrl(image) ?? image;
														return (
															<li key={image}>
																<a href={source} target="_blank" rel="noopener noreferrer">
																	{/* eslint-disable-next-line @next/next/no-img-element */}
																	<img
																		src={source}
																		alt=""
																		loading="lazy"
																		className="h-24 rounded border border-govuk-border object-cover"
																	/>
																</a>
															</li>
														);
													})}
												</ul>
											)}
										</li>
									))}
								</ol>
							</CardContent>
						</Card>
					)}
				</div>

				<div className="lg:col-span-5">
					<div className="space-y-4 lg:sticky lg:top-6">
						{awaitingDecision ? (
							<Card>
								<CardHeader>
									<CardTitle>Decision</CardTitle>
								</CardHeader>
								<CardContent>
									<JournalDecisionForm
										submissionId={submission.id}
										claimedHours={submission.journalHours ?? 0}
										creditsPerHour={CREDITS_PER_HOUR}
										reviewOn={isJournalReviewEnabled()}
										teammates={submission.teammates
											.filter((teammate) => teammate.status === 'SUBMITTED')
											.map((teammate) => ({
												id: teammate.id,
												name: viewerName(teammate.user, slackNames, canViewNames, 'Unnamed teammate')
											}))}
									/>
								</CardContent>
							</Card>
						) : (
							<ReviewStatusCard
								submission={submission}
								reviewerName={submission.reviewer
									? viewerName(submission.reviewer, slackNames, canViewNames, 'an admin')
									: null}
								teammates={submission.teammates.map((teammate) => ({
									id: teammate.id,
									name: viewerName(teammate.user, slackNames, canViewNames, 'Unnamed teammate'),
									approvedHours: teammate.ariApprovedHours,
									creditsAwarded: teammate.creditsAwarded
								}))}
							/>
						)}
					</div>
				</div>
			</div>
		</div>
	);
}
