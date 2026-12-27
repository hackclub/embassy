import { describe, expect, it } from 'bun:test';
import { earnedAwardBadges, type BadgeFacts } from './awardBadges';
import { medalRule, medalsToGo } from './medalLines';

const facts = (over: Partial<BadgeFacts>): BadgeFacts => ({
	projects: 1,
	hours: 0,
	standouts: 0,
	bestStreak: 0,
	aiProjects: 0,
	...over
});

const next = (given: BadgeFacts) => medalsToGo(given, earnedAwardBadges(given))[0];

describe('what is left for a medal', () => {
	it('says it in hours', () => {
		expect(next(facts({ hours: 63 }))).toEqual({ id: 'consul', left: '12 hours to Consul' });
		expect(next(facts({ hours: 74.2 }))?.left).toBe('1 hour to Consul');
	});

	it('starts with an approved project', () => {
		const none = facts({ projects: 0 });
		expect(next(none)).toEqual({ id: 'flake', left: 'An approved project to Flake' });
		expect(medalsToGo(none, [])[1]?.left).toBe('An approved project and 15 hours to Attaché');
	});

	it('names the standout the top medal needs', () => {
		expect(next(facts({ hours: 75 }))?.left).toBe('A standout project and 50 hours to Ambassador');
		expect(next(facts({ hours: 500 }))?.left).toBe('A standout project to Ambassador');
		expect(next(facts({ hours: 75, standouts: 1 }))?.left).toBe('50 hours to Ambassador');
	});

	it('is enough when it is done', () => {
		const done = facts({ hours: 63 + 12 });
		expect(earnedAwardBadges(done)).toContain('consul');
		const top = facts({ hours: 125, standouts: 1 });
		expect(earnedAwardBadges(top)).toContain('ambassador');
	});

	it('leaves out what a maker has, however they got it', () => {
		const ids = medalsToGo(facts({}), ['consul', 'flake', 'claude']).map(({ id }) => id);
		expect(ids).toEqual(['attache', 'envoy', 'ambassador']);
	});

	it('states the rule, not what somebody did', () => {
		expect(medalRule('flake')).toBe('first approved project');
		expect(medalRule('consul')).toBe('80 points from ships, hours and streaks');
		expect(medalRule('ambassador')).toBe('150 points and a standout project');
	});
});
