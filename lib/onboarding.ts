export type OnboardingStepKey =
  | "linkHackatime"
  | "createProject"
  | "logTime"
  | "joinSlack"
  | "ship";

export type OnboardingFacts = {
  slackChannelJoined: boolean;
  hackatimeLinked: boolean;
  latestProjectId: string | null;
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
  // shown instead when the maker is already on the page the step links to
  onPageDescription?: string;
  done: boolean;
};

export type OnboardingProgress = {
  steps: OnboardingStep[];
  complete: boolean;
};

export function buildOnboardingProgress(
  facts: OnboardingFacts,
  options: OnboardingOptions,
): OnboardingProgress {
  const projectHref = facts.latestProjectId
    ? `/me/projects/${encodeURIComponent(facts.latestProjectId)}`
    : "/me/projects";
  const steps: OnboardingStep[] = [];

  if (options.hackatimeConfigured) {
    steps.push({
      key: "linkHackatime",
      title: "Connect your Hackatime",
      description:
        "Hackatime counts the hours you spend coding. Connect it so your work counts here.",
      href: "/api/hackatime/authorize",
      actionLabel: "Connect Hackatime",
      done: facts.hackatimeLinked,
    });
  }

  steps.push(
    {
      key: "createProject",
      title: "Start a project",
      description: "What do you want to build? Give it a name. You can change it later.",
      href: "/me/projects?ship=1",
      actionLabel: "Name my project",
      done: facts.latestProjectId !== null,
    },
    {
      key: "logTime",
      title: "Log your hours",
      description:
        "Open your project, then pick its Hackatime project or write a journal entry about what you did.",
      href: projectHref,
      actionLabel: "Open my project",
      onPageDescription:
        "Pick your Hackatime project in this form, then save. Building hardware? Write a journal entry instead.",
      done: facts.journalCount + facts.journalLinkCount + facts.hackatimeClaimCount > 0,
    },
  );

  if (options.slackUrl) {
    steps.push({
      key: "joinSlack",
      title: "Say hi on Slack",
      description: "Join #embassy to get help and see what others are making.",
      href: options.slackUrl,
      actionLabel: "Open Slack",
      done: facts.slackChannelJoined,
    });
  }

  const shipped = facts.submissionCount > 0;
  steps.push({
    key: "ship",
    title: "Ship it",
    description:
      "Does it work? Press Ship it on your project page. Once it's approved, you get stamps for the shop.",
    href: projectHref,
    actionLabel: "Open my project",
    onPageDescription:
      "Fill in the details and add a screenshot. When it works, press Ship it. Once it's approved, you get stamps.",
    done: shipped,
  });

  // someone who has shipped knows the way, even if they skipped an earlier step
  return { steps, complete: shipped };
}
