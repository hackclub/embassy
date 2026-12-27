import { describe, expect, test } from 'bun:test';
import {
	CREDITS_PER_HOUR,
	MAX_COLLABORATORS_PER_PROJECT,
	MAX_PENDING_SUBMISSIONS_PER_USER,
	MAX_PROJECT_MEMBERS,
	zineCreditsPerHour,
} from '@/lib/constants';
import { STREAK_DAY_SECONDS } from '@/lib/daily-streak';
import { giftMaxOpen } from '@/lib/shopGiftCode';
import { shopRegionLabels, shopRegions } from '@/lib/shop-regions';
import { shopTerms } from '@/lib/shop-terms';

// the referrals and streak-freeze modules import @/lib/prisma next to the
// constants we need, and prisma refuses to load without a url. the dummy
// points at a closed port so nothing can ever connect.
process.env.DATABASE_URL ??= 'postgres://dummy:dummy@127.0.0.1:1/dummy';
const { activeReferralMinHours, referralAttachWindowDays } = await import('@/lib/referrals');
const { STREAK_FREEZE_COST } = await import('@/lib/services/streak-freeze.service');
const { embassyKnowledge } = await import('./knowledge');

const knowledge = embassyKnowledge();
const streakDayHours = STREAK_DAY_SECONDS / 3600;

describe('embassyKnowledge stays a short, pure text block', () => {
	test('is a non-empty string under the size budget', () => {
		expect(typeof knowledge).toBe('string');
		expect(knowledge.length).toBeGreaterThan(1000);
		expect(knowledge.length).toBeLessThan(9000);
	});

	test('returns the same text on every call', () => {
		expect(embassyKnowledge()).toBe(knowledge);
	});

	test('has no markdown syntax in it', () => {
		expect(knowledge).not.toContain('](');
		expect(knowledge).not.toContain('**');
		expect(knowledge).not.toContain('# ');
	});

	test('has no unfilled template holes', () => {
		expect(knowledge).not.toContain('undefined');
		expect(knowledge).not.toContain('NaN');
	});
});

describe('embassyKnowledge matches the repo constants', () => {
	test('states the stamps per hour rates', () => {
		expect(knowledge).toContain(`${CREDITS_PER_HOUR} stamps per tracked hour`);
		expect(knowledge).toContain(`${zineCreditsPerHour} stamps per hour instead`);
	});

	test('states the streak day length and freeze price', () => {
		expect(knowledge).toContain(`${streakDayHours} hour or more`);
		expect(knowledge).toContain(`${STREAK_FREEZE_COST} stamps from the leaderboard page`);
	});

	test('states the referral rules', () => {
		expect(knowledge).toContain(`${activeReferralMinHours} hours or more approved`);
		expect(knowledge).toContain(`first ${referralAttachWindowDays} days after someone signs up`);
	});

	test('states the submission, collaborator and gift limits', () => {
		expect(knowledge).toContain(`${MAX_PENDING_SUBMISSIONS_PER_USER} of your submissions`);
		expect(knowledge).toContain(`Up to ${MAX_PROJECT_MEMBERS} builders`);
		expect(knowledge).toContain(`up to ${MAX_COLLABORATORS_PER_PROJECT} collaborators`);
		expect(knowledge).toContain(`up to ${giftMaxOpen} gifts can be waiting at once`);
	});

	test('lists every shop region', () => {
		for (const region of shopRegions) {
			expect(knowledge).toContain(shopRegionLabels[region]);
		}
	});

	test('carries the shop terms word for word', () => {
		for (const term of shopTerms) {
			expect(knowledge).toContain(term);
		}
	});
});

describe('embassyKnowledge covers every topic in the brief', () => {
	const topics: [heading: string, marker: string][] = [
		['WHAT EMBASSY IS', 'Hack Club Passport or ID'],
		['STAMPS', 'stamps per tracked hour'],
		['HOW TO SHIP A PROJECT', '/me/projects'],
		['HACKATIME AND CLAIMED PROJECTS', 'hackatime.hackclub.com'],
		['WHAT REVIEWERS LOOK FOR', 'A rejection is not a ban'],
		['JOURNALS AND LAPSE FOR HARDWARE', 'lapse.hackclub.com'],
		['STREAKS AND FREEZES', 'Freezes cover missed days'],
		['SHOP', '/me/shop'],
		['GIFTS AND TIPS', '/me/gift'],
		['REFERRALS', '/me/referrals'],
		['COMMUNITY GOALS', 'lock a shop item'],
		['WHERE TO GET HELP', '/docs'],
		['WHERE TO GET HELP', '/guides'],
	];

	test('has every section heading', () => {
		for (const [heading] of topics) {
			expect(knowledge).toContain(heading);
		}
	});

	test('names each topic marker', () => {
		for (const [, marker] of topics) {
			expect(knowledge).toContain(marker);
		}
	});

	test('keeps the hour facts for the cards', () => {
		expect(knowledge).toContain('eight tracked hours is enough for a Passport, seven for an ID');
		expect(knowledge).toContain('fifteen for both');
		expect(knowledge).toContain('Journals are only for hardware');
	});
});

describe('embassyKnowledge keeps sensitive things out', () => {
	const bannedFragments = [
		'diplomatic',
		'fraud',
		'screening',
		'threshold',
		'superadmin',
		'flag',
		'ai check',
		'reviewer notes',
		'<!channel',
		'<!here',
		'@channel',
		'@here',
	];

	test('mentions none of them, case insensitive', () => {
		const lowered = knowledge.toLowerCase();
		for (const fragment of bannedFragments) {
			expect(lowered).not.toContain(fragment);
		}
	});

	test('has no slack channel or user ids in it', () => {
		expect(knowledge).not.toMatch(/C0[A-Z0-9]{8,}/);
		expect(knowledge).not.toMatch(/<@[UWB][A-Z0-9]+>/);
		expect(knowledge).not.toContain('slack.com/archives');
	});

	test('does not name review tiers or internal staff roles', () => {
		expect(knowledge).not.toContain('T1');
		expect(knowledge).not.toContain('T2');
		expect(knowledge).not.toContain('T3');
	});

	test('has no email addresses', () => {
		expect(knowledge).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
	});
});

test('names the help place without a channel id', async () => {
	const { embassyKnowledge } = await import('./knowledge');
	expect(embassyKnowledge()).toContain('The Embassy channel here on Slack is the help place');
	expect(embassyKnowledge()).not.toMatch(/\bC0[A-Z0-9]{7,}\b|<#/);
});
