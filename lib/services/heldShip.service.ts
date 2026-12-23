import { prisma } from '@/lib/prisma';
import { MAX_REVIEWABLE_HOURS } from '@/lib/constants';
import { mostPayableHours, readHoursHold, roundHours } from '@/lib/hoursHold';
import { notifyMakerOfReview } from '@/lib/services/review-notify.service';
import { settleApproved, SettleApprovedError } from '@/lib/services/settleApproved.service';
import { isAwaitingReview } from '@/lib/submission-status';
import { SubmissionAccountingError } from '@/lib/submission-accounting';

export type PayHeldShipResult = { ok: true; message: string } | { ok: false; error: string };

const alreadyDecided = 'This ship was already decided. Nothing was paid.';

export async function payHeldShip(input: {
	actorId: string;
	actorIsSuperadmin: boolean;
	submissionId: string;
	hours: number;
	// the number the admin ticked the box for
	confirmAbove?: number;
}): Promise<PayHeldShipResult> {
	const hours = roundHours(input.hours);
	const row = await prisma.submission.findUnique({
		where: { id: input.submissionId },
		select: { userId: true, status: true, creditsAwarded: true, hoursHold: true }
	});
	if (!row) return { ok: false, error: 'Submission not found.' };
	if (row.userId === input.actorId && !input.actorIsSuperadmin) {
		return { ok: false, error: 'You cannot pay your own ship. Ask a superadmin.' };
	}
	if (row.creditsAwarded !== null || !isAwaitingReview(row.status)) {
		return { ok: false, error: alreadyDecided };
	}
	const hold = readHoursHold(row.hoursHold);
	const most = hold && mostPayableHours(hold);
	if (!hold || most === null) {
		return { ok: false, error: "This ship isn't waiting for a confirmed number of hours." };
	}
	if (!Number.isFinite(hours) || hours <= 0) {
		return { ok: false, error: 'Hours must be above zero.' };
	}
	if (hours > most) {
		const what = hold.kind === 'typedHours' ? 'the maker typed' : 'on this ship';
		return { ok: false, error: `You can pay at most the ${most}h ${what}.` };
	}
	if (hours > MAX_REVIEWABLE_HOURS) {
		return { ok: false, error: `A single award cannot be above ${MAX_REVIEWABLE_HOURS}h.` };
	}

	try {
		const settled = await settleApproved({
			submissionId: input.submissionId,
			validZine: hold.validZine,
			allowDoubleDipReinstate: false,
			confirmedHours: hours,
			confirmedAbove:
				input.confirmAbove !== undefined && roundHours(input.confirmAbove) === hours,
			actor: { id: input.actorId, actorType: 'ADMIN' }
		});
		if (settled.already) return { ok: false, error: alreadyDecided };
		await notifyMakerOfReview(input.submissionId);
		const paid = `Paid ${hours}h on "${settled.title}".`;
		return settled.unified.ok
			? { ok: true, message: paid }
			: {
					ok: false,
					error: `${paid} The Unified handoff did not go through, so retry it from the project page: ${settled.unified.error}`
				};
	} catch (error) {
		if (error instanceof SettleApprovedError || error instanceof SubmissionAccountingError) {
			return { ok: false, error: error.message };
		}
		throw error;
	}
}
