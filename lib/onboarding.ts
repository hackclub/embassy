export type OnboardingStepKey = 'joinSlack' | 'linkHackatime' | 'createProject' | 'logTime' | 'ship';

export type OnboardingFacts = {
	slackChannelJoined: boolean;
	hackatimeLinked: boolean;
	projectCount: number;
	journalCount: number;
	journalLinkCount: number;
	hackatimeClaimCount: number;
	submissionCount: number;
};

export type OnboardingOptions = {
	slackUrl: string | null;
	hackatimeConfigured: boolean;
};

export type OnboardingStep = {
	key: OnboardingStepKey;
	title: string;
	description: string;
	href: string;
	actionLabel: string;
	external: boolean;
	done: boolean;
};

export type OnboardingProgress = {
	steps: OnboardingStep[];
	doneCount: number;
	nextStep: OnboardingStep | null;
	complete: boolean;
};

export function buildOnboardingProgress(
	facts: OnboardingFacts,
	options: OnboardingOptions
): OnboardingProgress {
	const steps: OnboardingStep[] = [];

	if (options.slackUrl) {
		steps.push({
			key: 'joinSlack',
			title: 'Say hi on Slack',
			description: 'Join #embassy to ask questions and see what others are building.',
			href: options.slackUrl,
			actionLabel: 'Open Slack',
			external: true,
			done: facts.slackChannelJoined
		});
	}

	if (options.hackatimeConfigured) {
		steps.push({
			key: 'linkHackatime',
			title: 'Link Hackatime',
			description: 'Hackatime counts the hours you code. Your hours earn the rewards.',
			href: '/api/hackatime/authorize',
			actionLabel: 'Link Hackatime',
			external: false,
			done: facts.hackatimeLinked
		});
	}

	steps.push(
		{
			key: 'createProject',
			title: 'Start a project',
			description: 'Give what you want to build a name. You can change everything later.',
			href: '/me/projects?tour=1',
			actionLabel: 'New project',
			external: false,
			done: facts.projectCount > 0
		},
		{
			key: 'logTime',
			title: 'Log your work',
			description: 'Attach a Hackatime project or write a journal entry as you build.',
			href: '/me/projects',
			actionLabel: 'Open projects',
			external: false,
			done: facts.journalCount + facts.journalLinkCount + facts.hackatimeClaimCount > 0
		},
		{
			key: 'ship',
			title: 'Ship it',
			description: 'When it works, ship it for review to earn credits for the shop.',
			href: '/guides/shipping',
			actionLabel: 'How shipping works',
			external: false,
			done: facts.submissionCount > 0
		}
	);

	const doneCount = steps.filter((step) => step.done).length;
	const nextStep = steps.find((step) => !step.done) ?? null;
	return { steps, doneCount, nextStep, complete: nextStep === null };
}

export function shouldShowOnboarding(
	progress: OnboardingProgress,
	dismissedAt: Date | null
): boolean {
	return !progress.complete && dismissedAt === null;
}
