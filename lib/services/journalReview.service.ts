import { prisma } from '@/lib/prisma';
import { auditLog } from '@/lib/audit';
import { creditsForHours } from '@/lib/helpers';
import { capToReshipHours } from '@/lib/reship';
import { mostPayableHours } from '@/lib/hoursHold';
import { awardHourLimit, recordHoursHold } from '@/lib/reshipCap';
import { publishShipLinks } from '@/lib/shipLinks';
import { getZineBonusEnabled } from '@/lib/appSettings';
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
	HoursHeldError,
	lockSubmissionUser,
	SubmissionAccountingError,
	SubmissionHeldError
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
	decision: JournalApproval
): Promise<{ paid: PaidRow[]; leadHeld: string | null }> {
	return prisma.$transaction(
		async (tx) => {
			await lockTeam(tx, rows);
			const paid: PaidRow[] = [];
			let leadHeld: string | null = null;
			const hasZine = decision.validZine && (await getZineBonusEnabled(tx));
			for (const { id } of [rows.lead, ...rows.teammates]) {
				const isLead = id === rows.lead.id;
				const row = await tx.submission.findUnique({ where: { id } });
				if (!row || row.status !== 'SUBMITTED' || row.creditsAwarded !== null) {
					if (isLead) throw new DecisionConflict();
					continue;
				}
				const reviewedHours = isLead ? decision.approvedHours : (decision.teammateHours[id] ?? 0);
				let hourLimit: number | null;
				try {
					hourLimit = await awardHourLimit(tx, row, { approvedHours: reviewedHours });
				} catch (error) {
					if (!(error instanceof SubmissionHeldError)) throw error;
					await recordHoursHold(tx, id, error, 'journalReview', decision.validZine, {
						ariTechnicalFeatures: decision.technicalFeatures,
						ariHoursReasoning: decision.hoursReasoning,
						ariDeflationReason: isLead ? decision.deflationReason : null
					});
					await auditLog(
						{
							entityType: 'Submission',
							entityId: id,
							action: 'SUBMISSION_APPROVAL_HELD',
							actor: actorId,
							actorType: 'ADMIN',
							beforeValue: { status: 'SUBMITTED' },
							afterValue: { status: 'SUBMITTED', source: 'journalReview', reason: error.message },
							description: `Journal review held ${isLead ? 'submission' : 'a teammate row on submission'} "${row.title}": ${error.message}`
						},
						tx
					);
					if (!isLead) continue;
					leadHeld = error.message;
					// paying the confirmed number settles only the lead, so the teammates go now
					if (error instanceof HoursHeldError && mostPayableHours(error.hold) !== null) continue;
					return { paid, leadHeld };
				}

				const approvedHours = capToReshipHours(reviewedHours, hourLimit);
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
				await publishShipLinks(tx, row);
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
			return { paid, leadHeld };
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

	let paid: PaidRow[] = [];
	let leadHeld: string | null = null;
	try {
		if (decision.kind === 'approve') {
			const approval = await approve(actorId, rows, decision);
			paid = approval.paid;
			leadHeld = approval.leadHeld;
		} else await refuse(actorId, rows, decision);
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

	if (leadHeld) {
		const others = paid.length > 0 ? ` ${paid.length} teammate(s) were approved.` : '';
		return { ok: false, error: `Held, the maker's ship was not approved or paid: ${leadHeld}${others}` };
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
