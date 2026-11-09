import Link from 'next/link';
import type { Submission } from '@/generated/prisma/client';
import { formatHours } from '@/lib/journalReview';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type ReviewedSubmission = Pick<
	Submission,
	| 'status'
	| 'projectId'
	| 'journalHours'
	| 'ariApprovedHours'
	| 'ariHoursReasoning'
	| 'ariDeflationReason'
	| 'ariTechnicalFeatures'
	| 'reviewReason'
	| 'reviewedAt'
	| 'creditsAwarded'
	| 'unifiedAirtableRecordId'
	| 'unifiedSentAt'
	| 'unifiedError'
>;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<div className="border-b border-govuk-border py-2 last:border-b-0">
			<dt className="text-xs text-muted-foreground">{label}</dt>
			<dd className="text-sm whitespace-pre-wrap break-words">{children}</dd>
		</div>
	);
}

export default function ReviewStatusCard({
	submission,
	reviewerName,
	teammates
}: {
	submission: ReviewedSubmission;
	reviewerName: string | null;
	teammates: { id: string; name: string; approvedHours: number | null; creditsAwarded: number | null }[];
}) {
	const approved = submission.status === 'ACCEPTED';

	return (
		<>
			<Card>
				<CardHeader>
					<CardTitle>Review</CardTitle>
				</CardHeader>
				<CardContent>
					<dl>
						<Row label="Reviewed">
							{submission.reviewedAt?.toLocaleString('en-GB') ?? 'Not recorded'}
							{reviewerName ? ` by ${reviewerName}` : ''}
						</Row>
						{approved && (
							<>
								<Row label="Hours">
									{formatHours(submission.ariApprovedHours)} approved of{' '}
									{formatHours(submission.journalHours)} reported
								</Row>
								{submission.ariDeflationReason && (
									<Row label="Why fewer hours">{submission.ariDeflationReason}</Row>
								)}
								<Row label="Hours reasoning">{submission.ariHoursReasoning ?? 'Not recorded'}</Row>
								<Row label="What was built">{submission.ariTechnicalFeatures ?? 'Not recorded'}</Row>
								<Row label="Credits paid">{submission.creditsAwarded ?? 'None'}</Row>
							</>
						)}
						<Row label="On the maker's dashboard">{submission.reviewReason ?? 'Nothing yet'}</Row>
					</dl>
					{teammates.length > 0 && (
						<ul role="list" className="mt-3 space-y-1 border-t border-govuk-border pt-3 text-sm">
							{teammates.map((teammate) => (
								<li key={teammate.id} className="flex justify-between gap-2">
									<span>{teammate.name}</span>
									<span className="tabular-nums text-muted-foreground">
										{formatHours(teammate.approvedHours)}
										{teammate.creditsAwarded !== null ? ` · ${teammate.creditsAwarded} credits` : ''}
									</span>
								</li>
							))}
						</ul>
					)}
				</CardContent>
			</Card>

			{approved && (
				<Card>
					<CardHeader>
						<CardTitle>Unified handoff</CardTitle>
					</CardHeader>
					<CardContent className="space-y-3">
						<dl>
							<Row label="Airtable record">
								{submission.unifiedAirtableRecordId ? (
									<span className="font-mono text-xs">{submission.unifiedAirtableRecordId}</span>
								) : (
									'Not created yet'
								)}
							</Row>
							<Row label="Sent">{submission.unifiedSentAt?.toLocaleString('en-GB') ?? 'Never'}</Row>
						</dl>
						{submission.unifiedError && (
							<p className="text-sm text-destructive">{submission.unifiedError}</p>
						)}
						{!submission.unifiedAirtableRecordId && submission.projectId && (
							<p className="text-sm">
								Retry the push from the{' '}
								<Link
									href={`/admin/projects/${submission.projectId}`}
									className="text-govuk-blue underline underline-offset-2"
								>
									project page
								</Link>
								. The credits are already paid either way.
							</p>
						)}
					</CardContent>
				</Card>
			)}
		</>
	);
}
