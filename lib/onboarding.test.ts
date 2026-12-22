import { describe, expect, it } from "bun:test";
import { buildOnboardingProgress, type OnboardingFacts } from "./onboarding";

const freshMaker: OnboardingFacts = {
  slackChannelJoined: false,
  hackatimeLinked: false,
  latestProjectId: null,
  journalCount: 0,
  journalLinkCount: 0,
  hackatimeClaimCount: 0,
  submissionCount: 0,
};

const allIntegrations = { slackUrl: "https://example.com/slack", hackatimeConfigured: true };

function doneKeys(facts: Partial<OnboardingFacts>) {
  return buildOnboardingProgress({ ...freshMaker, ...facts }, allIntegrations)
    .steps.filter((step) => step.done)
    .map((step) => step.key);
}

describe("buildOnboardingProgress", () => {
  it("starts a fresh maker on Hackatime with nothing done", () => {
    const progress = buildOnboardingProgress(freshMaker, allIntegrations);
    expect(progress.steps.map((step) => step.key)).toEqual([
      "linkHackatime",
      "createProject",
      "logTime",
      "joinSlack",
      "ship",
    ]);
    expect(progress.steps.some((step) => step.done)).toBe(false);
    expect(progress.complete).toBe(false);
  });

  it("drops the Slack and Hackatime steps when those are not configured", () => {
    const progress = buildOnboardingProgress(freshMaker, {
      slackUrl: null,
      hackatimeConfigured: false,
    });
    expect(progress.steps.map((step) => step.key)).toEqual(["createProject", "logTime", "ship"]);
  });

  it("counts a journal entry, a journal link or a Hackatime project as logged time", () => {
    expect(doneKeys({ journalCount: 1 })).toEqual(["logTime"]);
    expect(doneKeys({ journalLinkCount: 1 })).toEqual(["logTime"]);
    expect(doneKeys({ hackatimeClaimCount: 2 })).toEqual(["logTime"]);
  });

  it("sends the later steps to the maker's own project", () => {
    const { steps } = buildOnboardingProgress(
      { ...freshMaker, latestProjectId: "project1" },
      allIntegrations,
    );
    expect(steps.find((step) => step.key === "ship")?.href).toBe("/me/projects/project1");
  });

  it("is complete after the first ship even when an earlier step was skipped", () => {
    const progress = buildOnboardingProgress(
      { ...freshMaker, latestProjectId: "project1", submissionCount: 1 },
      allIntegrations,
    );
    expect(progress.complete).toBe(true);
  });
});
