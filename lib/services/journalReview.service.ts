import { prisma } from '@/lib/prisma';
import { auditLog } from '@/lib/audit';
import { creditsForHours } from '@/lib/helpers';
import { projectHasZine } from '@/lib/zine';
import { zineBonusAllowed, zineBonusVerdict, type ZineRepoVerdict } from '@/lib/zineRepo';
import {
	acceptedReason,
	formatHours,
	isJournalReviewEnabled,
	journalReviewScope,
	parseJournalDecision,
	type JournalApproval,
	type JournalDecisionInput,
	type JournalRefusal
} from '@/lib/journalReview';
import { createLogger } from '@/lib/logger';
import { addCredits } from '@/lib/services/credits.service';
import { notifyMakerOfReview } from '@/lib/services/review-notify.service';
import { isUnifiedEnabled, pushFinalSubmission } from '@/lib/unified';
import {
	assertSubmissionCanBeAwarded,
	lockSubmissionUser,
	SubmissionAccountingError
} from '@/lib/submission-accounting';

export type JournalReviewResult = { ok: true; message: string } | { ok: false; error: string };

const reviewLog = createLogger({ component: 'journal-review' });

class DecisionConflict extends Error {}

type ReviewRows = {
	lead: { id: string; userId: string };
	projectId: string | null;
	teammates: readonly { id: string; userId: string }[];
};

type PaidRow = { id: string; approvedHours: number; credits: number; zineBonus: boolean };

async function lockTeam(tx: Parameters<typeof lockSubmissionUser>[0], rows: ReviewRows) {
	const userIds = [...new Set([rows.lead.userId, ...rows.teammates.map((row) => row.userId)])];
	for (const userId of userIds.sort()) await lockSubmissionUser(tx, userId);
}

async function refuse(actorId: string, rows: ReviewRows, decision: JournalRefusal): Promise<void> {
	const pending = { status: 'SUBMITTED' as const, creditsAwarded: null };
	const refused = {
		status: 'REJECTED' as const,
		reviewedById: actorId,
		reviewedAt: new Date(),
		reviewReason: decision.noteToMaker,
		ariDecision: decision.kind === 'changes' ? 'changes' : 'rejected'
	};
	await prisma.$transaction(
		async (tx) => {
			await lockTeam(tx, rows);
			const claimed = await tx.submission.updateMany({
				where: { id: rows.lead.id, ...pending },
				data: refused
			});
			if (claimed.count === 0) throw new DecisionConflict();
			await tx.submission.updateMany({
				where: { teamLeadSubmissionId: rows.lead.id, ...pending },
				data: refused
			});
		},
		{ isolationLevel: 'ReadCommitted' }
	);
}

async function approve(
	actorId: string,
	rows: ReviewRows,
	decision: JournalApproval,
	zineRepo: ZineRepoVerdict
): Promise<PaidRow[]> {
	return prisma.$transaction(
		async (tx) => {
			await lockTeam(tx, rows);
			const paid: PaidRow[] = [];
			const hasZine = zineBonusAllowed(await projectHasZine(tx, rows.projectId), zineRepo);
			for (const { id } of [rows.lead, ...rows.teammates]) {
				const isLead = id === rows.lead.id;
				const row = await tx.submission.findUnique({ where: { id } });
				if (!row || row.status !== 'SUBMITTED' || row.creditsAwarded !== null) {
					if (isLead) throw new DecisionConflict();
					continue;
				}
				await assertSubmissionCanBeAwarded(tx, row);

				const approvedHours = isLead ? decision.approvedHours : (decision.teammateHours[id] ?? 0);
				const credits = creditsForHours(approvedHours, { hasZine });
				await tx.submission.update({
					where: { id },
					data: {
						status: 'ACCEPTED',
						creditsAwarded: credits,
						zineBonus: hasZine && credits > 0,
						reviewedById: actorId,
						reviewedAt: new Date(),
						reviewReason: acceptedReason({
							noteToMaker: decision.noteToMaker,
							approvedHours,
							claimedHours: row.journalHours
						}),
						ariApprovedHours: approvedHours,
						ariTechnicalFeatures: decision.technicalFeatures,
						ariHoursReasoning: decision.hoursReasoning,
						ariDeflationReason: isLead ? decision.deflationReason : null,
						// the unified handoff only forwards a row marked as a finished, approved review
						ariPhase: 'reviewed',
						ariDecision: 'approved'
					}
				});
				if (credits > 0) {
					await addCredits(
						{
							userId: row.userId,
							amount: credits,
							type: 'EARNED',
							submissionId: id,
							description: `Credits for accepted submission: ${row.title}`,
							actor: { id: actorId, actorType: 'ADMIN' }
						},
						tx
					);
				}
				paid.push({ id, approvedHours, credits, zineBonus: hasZine && credits > 0 });
			}
			return paid;
		},
		{ isolationLevel: 'ReadCommitted' }
	);
}

async function pushToUnified(submissionId: string): Promise<string | null> {
	try {
		const pushed = await pushFinalSubmission(submissionId);
		if (pushed.ok) return null;
		reviewLog.error(
			{ submissionId, err: pushed.error },
			'the unified handoff failed after a journal review approval settled; the record is flagged for retry'
		);
		return pushed.error;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		reviewLog.error(
			{ submissionId, err: message },
			'the unified handoff threw after a journal review approval settled; the record is flagged for retry'
		);
		return message;
	}
}

export async function decideJournalReview(
	actorId: string,
	submissionId: string,
	input: JournalDecisionInput
): Promise<JournalReviewResult> {
	if (!isJournalReviewEnabled()) {
		return { ok: false, error: 'Journal review is off (FEATURE_JOURNAL_REVIEW).' };
	}
	const submission = await prisma.submission.findFirst({
		where: { id: submissionId, ...journalReviewScope },
		select: {
			id: true,
			userId: true,
			title: true,
			status: true,
			creditsAwarded: true,
			journalHours: true,
			projectId: true,
			project: { select: { title: true, flaggedAt: true } },
			teammates: { where: { status: 'SUBMITTED' }, select: { id: true, userId: true } }
		}
	});
	if (!submission) return { ok: false, error: 'That submission is not in the journal review queue.' };
	if (submission.status !== 'SUBMITTED' || submission.creditsAwarded !== null) {
		return { ok: false, error: `This submission was already decided. It is ${submission.status}.` };
	}
	if (submission.project?.flaggedAt) {
		return { ok: false, error: 'This project is flagged. Clear the flag before deciding it.' };
	}

	const parsed = parseJournalDecision(input, {
		claimedHours: submission.journalHours ?? 0,
		teammateIds: submission.teammates.map((row) => row.id)
	});
	if (!parsed.ok) return parsed;
	const decision = parsed.decision;
	const rows: ReviewRows = {
		lead: submission,
		projectId: submission.projectId,
		teammates: submission.teammates
	};
	const title = submission.project?.title ?? submission.title;

	let zineRepo: ZineRepoVerdict = 'notNeeded';
	if (decision.kind === 'approve') {
		zineRepo = await zineBonusVerdict(prisma, submission.projectId);
		if (zineRepo === 'unavailable') {
			return {
				ok: false,
				error: 'GitHub could not be reached to check the zine in the repo. Nothing was approved or paid. Try again in a moment.'
			};
		}
	}

	let paid: PaidRow[] = [];
	try {
		if (decision.kind === 'approve') paid = await approve(actorId, rows, decision, zineRepo);
		else await refuse(actorId, rows, decision);
	} catch (error) {
		if (error instanceof DecisionConflict) {
			return { ok: false, error: 'Someone else decided this submission a moment ago. Refresh.' };
		}
		if (error instanceof SubmissionAccountingError) {
			return { ok: false, error: `Nothing was approved or paid: ${error.message}` };
		}
		throw error;
	}

	if (decision.kind !== 'approve') {
		const rowIds = [submission.id, ...submission.teammates.map((row) => row.id)];
		const verb = decision.kind === 'changes' ? 'requested changes on' : 'rejected';
		await auditLog({
			entityType: 'Submission',
			entityId: submission.id,
			action: 'SUBMISSION_REJECTED',
			actor: actorId,
			actorType: 'ADMIN',
			beforeValue: { status: submission.status },
			afterValue: { status: 'REJECTED', decision: decision.kind, teamRows: rowIds.length },
			description: `Journal review ${verb} submission "${title}"`
		});
		for (const rowId of rowIds) await notifyMakerOfReview(rowId);
		return {
			ok: true,
			message:
				decision.kind === 'changes'
					? `Asked for changes on "${title}". The maker has your note.`
					: `Rejected "${title}". The maker has your note.`
		};
	}

	const unifiedOn = isUnifiedEnabled();
	const unifiedFailures: string[] = [];
	for (const row of paid) {
		const isLead = row.id === submission.id;
		await auditLog({
			entityType: 'Submission',
			entityId: row.id,
			action: 'SUBMISSION_ACCEPTED',
			actor: actorId,
			actorType: 'ADMIN',
			beforeValue: { status: 'SUBMITTED' },
			afterValue: {
				status: 'ACCEPTED',
				source: 'journalReview',
				approvedHours: row.approvedHours,
				creditsAwarded: row.credits,
				zineBonus: row.zineBonus,
				...(isLead
					? { claimedHours: submission.journalHours, deflationReason: decision.deflationReason }
					: { teamLeadSubmissionId: submission.id })
			},
			description: isLead
				? `Journal review approved ${formatHours(row.approvedHours)} of ${formatHours(submission.journalHours)} on submission "${title}"`
				: `Journal review approved ${formatHours(row.approvedHours)} for a teammate on submission "${title}"`
		});
		await notifyMakerOfReview(row.id);
		const failure = unifiedOn ? await pushToUnified(row.id) : null;
		if (failure) unifiedFailures.push(failure);
	}

	const summary = `Approved ${formatHours(decision.approvedHours)} on "${title}" and paid the credits.`;
	if (!unifiedOn) {
		return { ok: true, message: `${summary} Unified is off, so nothing was handed on.` };
	}
	return unifiedFailures.length === 0
		? { ok: true, message: `${summary} It has been handed to Unified.` }
		: {
				ok: false,
				error: `${summary} The Unified handoff did not go through, so retry it from the project page: ${unifiedFailures[0]}`
			};
}
