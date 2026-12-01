export const tourDoneFlag = "embassy-tour-done";

export const tourSelectors = {
  newProject: '[data-tour="new-project"]',
  newProjectCard: '[data-tour="new-project-card"]',
};

export type TourStep = {
  element?: string;
  popover: { title: string; description: string };
  requireAction?: "project";
  waitForElement?: number;
};

export function buildTourSteps(): TourStep[] {
  return [
    {
      element: tourSelectors.newProject,
      popover: {
        title: "Make your first project",
        description: "Give what you are building a name. Create it to move on.",
      },
      requireAction: "project",
      waitForElement: 5000,
    },
    {
      element: tourSelectors.newProjectCard,
      popover: {
        title: "Ship it when ready",
        description:
          "Open your project to fill in the details. When it is ready for review, press Ship it on its page.",
      },
      waitForElement: 5000,
    },
    {
      popover: {
        title: "Stuck on anything",
        description:
          "Come say hi in #embassy on Slack or email passports@hackclub.com. We would love to hear from you.",
      },
    },
    {
      popover: {
        title: "You are set",
        description:
          "That is the whole loop: build a project, then ship it. The tour is over.",
      },
    },
  ];
}
