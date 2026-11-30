import type { Prisma } from '@/generated/prisma/client';
import { MAX_REVIEWABLE_HOURS } from '@/lib/constants';

export function isJournalReviewEnabled(): boolean {
	return (process.env.FEATURE_JOURNAL_REVIEW ?? '').trim().toLowerCase() === 'true';
}

// in-flight ari ships keep their ari id, so they stay with ari
export const journalReviewScope = {
	hackatimeWaived: true,
	ariSubmissionId: null,
	teamLeadSubmissionId: null,
	hackatimeSourceProjects: { isEmpty: true },
	journalMarkdown: { not: null },
	journalFetchedAt: { not: null },
	journalHours: { gt: 0 },
	teammates: { none: { hackatimeWaived: false } }
} satisfies Prisma.SubmissionWhereInput;

export const journalReviewTabs = ['toReview', 'decided'] as const;
export type JournalReviewTab = (typeof journalReviewTabs)[number];

export function journalReviewTabWhere(tab: JournalReviewTab): Prisma.SubmissionWhereInput {
	if (tab === 'toReview') return { ...journalReviewScope, status: 'SUBMITTED' };
	return {
		...journalReviewScope,
		status: { in: ['ACCEPTED', 'REJECTED'] },
		reviewedAt: { not: null }
	};
}

export const deflationTolerance = 0.05;

const noteMax = 1800;
const justificationMax = 2000;

export type JournalApproval = {
	kind: 'approve';
	approvedHours: number;
	hoursReasoning: string;
	technicalFeatures: string;
	deflationReason: string | null;
	noteToMaker: string | null;
	teammateHours: Record<string, number>;
	validZine: boolean;
};

export type JournalRefusal = { kind: 'changes' | 'reject'; noteToMaker: string };

export type JournalDecision = JournalApproval | JournalRefusal;

export type JournalDecisionInput = {
	kind: string;
	approvedHours?: string;
	hoursReasoning?: string;
	technicalFeatures?: string;
	deflationReason?: string;
	noteToMaker?: string;
	teammateHours?: Record<string, string>;
	validZine?: boolean;
};

export type JournalDecisionResult =
	| { ok: true; decision: JournalDecision }
	| { ok: false; error: string };

function roundHours(hours: number): number {
	return Math.round(hours * 100) / 100;
}

function parseHours(raw: string | undefined): number | null {
	const text = (raw ?? '').trim();
	if (!/^\d+(\.\d+)?$/.test(text)) return null;
	const hours = Number(text);
	return Number.isFinite(hours) ? roundHours(hours) : null;
}

export function parseJournalDecision(
	input: JournalDecisionInput,
	context: { claimedHours: number; teammateIds: readonly string[] }
): JournalDecisionResult {
	const noteToMaker = (input.noteToMaker ?? '').trim();
	if (noteToMaker.length > noteMax) {
		return { ok: false, error: `Keep the note to the maker under ${noteMax} characters.` };
	}

	if (input.kind === 'changes' || input.kind === 'reject') {
		if (!noteToMaker) {
			return { ok: false, error: 'Tell the maker what to fix or why this was not approved.' };
		}
		return { ok: true, decision: { kind: input.kind, noteToMaker } };
	}
	if (input.kind !== 'approve') return { ok: false, error: 'Pick a decision.' };

	const claimedHours = roundHours(context.claimedHours);
	const approvedHours = parseHours(input.approvedHours);
	if (approvedHours === null || approvedHours <= 0) {
		return { ok: false, error: 'Approved hours must be a number above zero.' };
	}
	if (approvedHours > claimedHours) {
		return {
			ok: false,
			error: `You can approve at most the ${claimedHours}h the maker reported.`
		};
	}
	if (approvedHours > MAX_REVIEWABLE_HOURS) {
		return { ok: false, error: `A single award cannot be above ${MAX_REVIEWABLE_HOURS}h.` };
	}

	const hoursReasoning = (input.hoursReasoning ?? '').trim();
	const technicalFeatures = (input.technicalFeatures ?? '').trim();
	const deflationReason = (input.deflationReason ?? '').trim();
	if (!hoursReasoning) {
		return { ok: false, error: 'Say how the journal and repo support the hours you approved.' };
	}
	if (!technicalFeatures) {
		return { ok: false, error: 'Describe what was actually built.' };
	}
	if (
		[hoursReasoning, technicalFeatures, deflationReason].some(
			(text) => text.length > justificationMax
		)
	) {
		return { ok: false, error: `Keep each justification under ${justificationMax} characters.` };
	}
	const deflated = claimedHours - approvedHours >= deflationTolerance;
	if (deflated && !deflationReason) {
		return { ok: false, error: 'Say why you approved fewer hours than the maker reported.' };
	}

	const teammateHours: Record<string, number> = {};
	for (const teammateId of context.teammateIds) {
		const raw = input.teammateHours?.[teammateId];
		const hours = (raw ?? '').trim() === '' ? 0 : parseHours(raw);
		if (hours === null) return { ok: false, error: 'Teammate hours must be numbers.' };
		if (hours > claimedHours) {
			return {
				ok: false,
				error: `A teammate cannot be approved for more than the ${claimedHours}h on the journal.`
			};
		}
		teammateHours[teammateId] = hours;
	}

	return {
		ok: true,
		decision: {
			kind: 'approve',
			approvedHours,
			hoursReasoning,
			technicalFeatures,
			deflationReason: deflated ? deflationReason : null,
			noteToMaker: noteToMaker || null,
			teammateHours,
			validZine: input.validZine === true
		}
	};
}

export function formatHours(hours: number | null | undefined): string {
	return `${Math.round((hours ?? 0) * 10) / 10}h`;
}

export const approvedWithoutNote = "Shipped! Your project's been approved. Nice one.";

export function acceptedReason(input: {
	noteToMaker: string | null;
	approvedHours: number;
	claimedHours: number | null;
}): string {
	const note = input.noteToMaker?.trim() || approvedWithoutNote;
	const deflated =
		input.claimedHours != null && input.claimedHours - input.approvedHours >= deflationTolerance;
	return deflated
		? `${note}\n\nHours: ${formatHours(input.approvedHours)} counted (${formatHours(input.claimedHours)} reported).`
		: note;
}
