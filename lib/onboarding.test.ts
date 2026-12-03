import { describe, expect, it } from 'bun:test';
import { buildOnboardingProgress, shouldShowOnboarding, type OnboardingFacts } from './onboarding';

const freshUser: OnboardingFacts = {
	slackChannelJoined: false,
	hackatimeLinked: false,
	projectCount: 0,
	journalCount: 0,
	journalLinkCount: 0,
	hackatimeClaimCount: 0,
	submissionCount: 0
};

const allIntegrations = { slackUrl: 'https://example.com/slack', hackatimeConfigured: true };

describe('buildOnboardingProgress', () => {
	it('starts a fresh user on the first step with nothing done', () => {
		const progress = buildOnboardingProgress(freshUser, allIntegrations);
		expect(progress.steps.map((step) => step.key)).toEqual([
			'joinSlack',
			'linkHackatime',
			'createProject',
			'logTime',
			'ship'
		]);
		expect(progress.doneCount).toBe(0);
		expect(progress.nextStep?.key).toBe('joinSlack');
		expect(progress.complete).toBe(false);
	});

	it('drops slack and hackatime steps when those integrations are not configured', () => {
		const progress = buildOnboardingProgress(freshUser, {
			slackUrl: null,
			hackatimeConfigured: false
		});
		expect(progress.steps.map((step) => step.key)).toEqual(['createProject', 'logTime', 'ship']);
	});

	it('points at the first unfinished step even when later ones are done', () => {
		const progress = buildOnboardingProgress(
			{ ...freshUser, slackChannelJoined: true, projectCount: 1, submissionCount: 1 },
			allIntegrations
		);
		expect(progress.doneCount).toBe(3);
		expect(progress.nextStep?.key).toBe('linkHackatime');
	});

	it('counts any of journal entries, journal links or hackatime claims as logged work', () => {
		for (const facts of [
			{ journalCount: 1 },
			{ journalLinkCount: 1 },
			{ hackatimeClaimCount: 2 }
		]) {
			const progress = buildOnboardingProgress({ ...freshUser, ...facts }, allIntegrations);
			expect(progress.steps.find((step) => step.key === 'logTime')?.done).toBe(true);
		}
	});

	it('is complete once every step is done', () => {
		const progress = buildOnboardingProgress(
			{
				slackChannelJoined: true,
				hackatimeLinked: true,
				projectCount: 1,
				journalCount: 0,
				journalLinkCount: 0,
				hackatimeClaimCount: 1,
				submissionCount: 1
			},
			allIntegrations
		);
		expect(progress.complete).toBe(true);
		expect(progress.nextStep).toBeNull();
	});
});

describe('shouldShowOnboarding', () => {
	it('hides the checklist after dismissal or completion', () => {
		const incomplete = buildOnboardingProgress(freshUser, allIntegrations);
		expect(shouldShowOnboarding(incomplete, null)).toBe(true);
		expect(shouldShowOnboarding(incomplete, new Date())).toBe(false);

		const complete = buildOnboardingProgress(
			{ ...freshUser, projectCount: 1, journalCount: 1, submissionCount: 1 },
			{ slackUrl: null, hackatimeConfigured: false }
		);
		expect(shouldShowOnboarding(complete, null)).toBe(false);
	});
});
