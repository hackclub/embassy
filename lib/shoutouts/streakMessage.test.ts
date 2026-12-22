import { describe, expect, test } from 'bun:test';
import { buildStreakShoutout } from './streakMessage';

const milestones = [3, 5, 7, 14, 30, 50, 100, 150, 200];

function textFor(streak: number, variant: number, personalBest = false): string {
	return buildStreakShoutout({ slackId: 'U123', streak, personalBest, variant }).text;
}

describe('buildStreakShoutout', () => {
	test('has several wordings per milestone that mention the maker', () => {
		for (const streak of milestones) {
			const wordings = [0, 1, 2].map((variant) => textFor(streak, variant));
			expect(new Set(wordings).size).toBe(3);
			for (const text of wordings) expect(text).toContain('<@U123>');
		}
	});

	test('wraps any variant around the wordings', () => {
		expect(textFor(7, 3)).toBe(textFor(7, 0));
		expect(textFor(7, 1001)).toBe(textFor(7, 1001 % 3));
	});

	test('uses the real number past 100', () => {
		for (const variant of [0, 1, 2]) expect(textFor(150, variant)).toContain('150');
	});

	test('mentions a personal best only when there is one', () => {
		expect(textFor(5, 0, true)).toContain('best streak ever');
		expect(textFor(5, 0)).not.toContain('best streak ever');
	});

	test('returns one section and no button', () => {
		const message = buildStreakShoutout({
			slackId: 'U123',
			streak: 3,
			personalBest: false,
			variant: 0
		});
		expect(message.blocks).toEqual([
			{ type: 'section', text: { type: 'mrkdwn', text: message.text } }
		]);
	});
});
