import { expect, test } from 'bun:test';
import type { AriKnownWebhookEvent } from '@hackclub/ari';
import { Prisma } from '@/generated/prisma/client';
import { journalEvidenceUpdate, readJournalEvidence, reviewedJournal } from './journalEvidence';

function approval(stages: unknown): AriKnownWebhookEvent {
	return { event: 'review.approved', stages } as unknown as AriKnownWebhookEvent;
}

const cut = { index: 1, claimed_seconds: 7200, credited_seconds: 3600, reason: ' Too long. ' };
const block = {
	stage: 't2',
	hours: { journal_entries: [cut], journal_entries_not_counted: [0] },
	justification: {
		alternate_tracking: [{ kind: 'journal', url: 'https://example.com/log', note: 'photos match' }]
	}
};

test('keeps the cuts, the entries left out and the tracking note of the last t2 block', () => {
	const older = { stage: 't2', hours: { journal_entries: [{ ...cut, index: 5 }] } };
	const evidence = reviewedJournal(approval([older, block, { stage: 't3' }]));
	expect(evidence).toEqual({
		cuts: [{ index: 1, claimedSeconds: 7200, creditedSeconds: 3600, reason: 'Too long.' }],
		notCounted: [0],
		trackingNote: 'journal: https://example.com/log: photos match'
	});
	expect(readJournalEvidence(JSON.parse(JSON.stringify(evidence)))).toEqual(evidence!);
});

test('drops rows that are not a cut', () => {
	const rows = [
		{ ...cut, credited_seconds: 7200 },
		{ ...cut, index: -1 },
		{ ...cut, claimed_seconds: '7200' },
		null
	];
	expect(reviewedJournal(approval([{ stage: 't2', hours: { journal_entries: rows } }]))).toBeNull();
	expect(reviewedJournal(approval(undefined))).toBeNull();
	expect(readJournalEvidence('nonsense').cuts).toEqual([]);
});

test('an approval with nothing to say clears the one before, and a teammate gets no cuts', () => {
	expect(journalEvidenceUpdate(approval([]), false).journalEvidence).toBe(Prisma.DbNull);
	expect(journalEvidenceUpdate(approval([block]), true).journalEvidence).toBe(Prisma.DbNull);
});
