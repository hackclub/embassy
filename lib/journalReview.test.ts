import { describe, expect, test } from 'bun:test';
import { acceptedReason, parseJournalDecision } from './journalReview';

const context = { claimedHours: 12, teammateIds: ['teammateOne'] };

const approval = {
	kind: 'approve',
	approvedHours: '12',
	hoursReasoning: 'Six dated sessions with photos that match the commits.',
	technicalFeatures: 'A battery lamp with a custom charging board.'
};

describe('parseJournalDecision', () => {
	test('approves the full claim without a deflation reason', () => {
		const result = parseJournalDecision(approval, context);
		expect(result).toEqual({
			ok: true,
			decision: {
				kind: 'approve',
				approvedHours: 12,
				hoursReasoning: approval.hoursReasoning,
				technicalFeatures: approval.technicalFeatures,
				deflationReason: null,
				noteToMaker: null,
				teammateHours: { teammateOne: 0 },
				validZine: false
			}
		});
	});

	test('carries the valid zine tick only when it is exactly true', () => {
		const ticked = parseJournalDecision({ ...approval, validZine: true }, context);
		expect(ticked.ok && ticked.decision.kind === 'approve' && ticked.decision.validZine).toBe(true);
		const unticked = parseJournalDecision(approval, context);
		expect(unticked.ok && unticked.decision.kind === 'approve' && unticked.decision.validZine).toBe(false);
	});

	test('never approves more than the maker reported', () => {
		const result = parseJournalDecision({ ...approval, approvedHours: '12.5' }, context);
		expect(result.ok).toBe(false);
	});

	test('refuses zero, negative and non-numeric hours', () => {
		for (const approvedHours of ['0', '-3', 'abc', '', '1e3', 'Infinity']) {
			expect(parseJournalDecision({ ...approval, approvedHours }, context).ok).toBe(false);
		}
	});

	test('a deflation needs its reason, and keeps it', () => {
		const deflated = { ...approval, approvedHours: '8' };
		expect(parseJournalDecision(deflated, context).ok).toBe(false);
		const result = parseJournalDecision(
			{ ...deflated, deflationReason: 'Two sessions have no photos or commits.' },
			context
		);
		expect(result.ok && result.decision.kind === 'approve' && result.decision.deflationReason).toBe(
			'Two sessions have no photos or commits.'
		);
	});

	test('an approval needs hours reasoning and a description of the build', () => {
		expect(parseJournalDecision({ ...approval, hoursReasoning: '  ' }, context).ok).toBe(false);
		expect(parseJournalDecision({ ...approval, technicalFeatures: '' }, context).ok).toBe(false);
	});

	test('teammate hours are capped at the journal and ignore unknown rows', () => {
		const over = parseJournalDecision(
			{ ...approval, teammateHours: { teammateOne: '13' } },
			context
		);
		expect(over.ok).toBe(false);
		const result = parseJournalDecision(
			{ ...approval, teammateHours: { teammateOne: '4.5', stranger: '99' } },
			context
		);
		expect(result.ok && result.decision.kind === 'approve' && result.decision.teammateHours).toEqual({
			teammateOne: 4.5
		});
	});

	test('changes and rejections need a note for the maker', () => {
		expect(parseJournalDecision({ kind: 'changes' }, context).ok).toBe(false);
		expect(parseJournalDecision({ kind: 'reject', noteToMaker: ' ' }, context).ok).toBe(false);
		expect(parseJournalDecision({ kind: 'reject', noteToMaker: 'Not your build.' }, context)).toEqual({
			ok: true,
			decision: { kind: 'reject', noteToMaker: 'Not your build.' }
		});
	});

	test('refuses a decision it does not know', () => {
		expect(parseJournalDecision({ ...approval, kind: 'ACCEPTED' }, context).ok).toBe(false);
	});
});

describe('acceptedReason', () => {
	test('tells the maker when fewer hours were counted', () => {
		expect(acceptedReason({ noteToMaker: 'Nice lamp.', approvedHours: 8, claimedHours: 12 })).toBe(
			'Nice lamp.\n\nHours: 8h counted (12h reported).'
		);
	});

	test('says nothing about hours when the claim was approved in full', () => {
		expect(acceptedReason({ noteToMaker: null, approvedHours: 12, claimedHours: 12 })).toBe(
			"Shipped! Your project's been approved. Nice one."
		);
	});
});
