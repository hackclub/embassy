import type { AriKnownWebhookEvent } from '@hackclub/ari';
import { Prisma } from '@/generated/prisma/client';

export type JournalCut = {
	index: number;
	claimedSeconds: number;
	creditedSeconds: number;
	reason: string;
};

export type JournalEvidence = {
	cuts: JournalCut[];
	notCounted: number[];
	trackingNote: string | null;
};

type Loose = Record<string, unknown>;

export const noJournalEvidence: JournalEvidence = { cuts: [], notCounted: [], trackingNote: null };

const mostEntries = 200;

function record(value: unknown): Loose {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Loose)
		: {};
}

function list(value: unknown): unknown[] {
	return Array.isArray(value) ? value.slice(0, mostEntries) : [];
}

function isWhole(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function cutFrom(index: unknown, claimed: unknown, credited: unknown, reason: unknown) {
	if (!isWhole(index) || !isWhole(claimed) || !isWhole(credited) || credited >= claimed) return [];
	return [{ index, claimedSeconds: claimed, creditedSeconds: credited, reason: text(reason) }];
}

function typedTracking(rows: unknown): string | null {
	const lines = list(rows)
		.map(record)
		.map((row) => [row.kind, row.url, row.note].map(text).filter(Boolean).join(': '));
	return lines.filter(Boolean).join('; ') || null;
}

export function reviewedJournal(event: AriKnownWebhookEvent): JournalEvidence | null {
	const stages = list(record(event).stages).map(record);
	const block = stages.reverse().find((stage) => stage.stage === 't2');
	const hours = record(block?.hours);
	const evidence: JournalEvidence = {
		cuts: list(hours.journal_entries)
			.map(record)
			.flatMap((cut) => cutFrom(cut.index, cut.claimed_seconds, cut.credited_seconds, cut.reason)),
		notCounted: list(hours.journal_entries_not_counted).filter(isWhole),
		trackingNote: typedTracking(record(block?.justification).alternate_tracking)
	};
	const isEmpty =
		evidence.cuts.length === 0 && evidence.notCounted.length === 0 && !evidence.trackingNote;
	return isEmpty ? null : evidence;
}

export function readJournalEvidence(stored: unknown): JournalEvidence {
	const evidence = record(stored);
	return {
		cuts: list(evidence.cuts)
			.map(record)
			.flatMap((cut) => cutFrom(cut.index, cut.claimedSeconds, cut.creditedSeconds, cut.reason)),
		notCounted: list(evidence.notCounted).filter(isWhole),
		trackingNote: text(evidence.trackingNote) || null
	};
}

// always written, so a new approval never keeps the cuts of the one before it
export function journalEvidenceUpdate(event: AriKnownWebhookEvent, teammate: boolean) {
	const evidence = teammate ? null : reviewedJournal(event);
	return { journalEvidence: evidence ?? Prisma.DbNull };
}
