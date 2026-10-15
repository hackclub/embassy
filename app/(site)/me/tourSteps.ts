export const TOUR_DONE_FLAG = "embassy-tour-done";

export const TOUR_SELECTORS = {
  newProject: '[data-tour="new-project"]',
  openJournal: '[data-tour="open-journal"]',
  ticketStub: '[data-tour="ticket-stub"]',
};

export type TourStep = {
  element?: string;
  popover: { title: string; description: string };
  requireAction?: "project" | "journal";
  waitForElement?: number;
};

export function buildTourSteps(): TourStep[] {
  return [
    {
      element: TOUR_SELECTORS.newProject,
      popover: {
        title: "Make your first project",
        description: "Describe what you are building and link the exact Hackatime project name, so your hours can be verified. Create it to move on.",
      },
      requireAction: "project",
      waitForElement: 5000,
    },
    {
      element: TOUR_SELECTORS.openJournal,
      popover: {
        title: "Write your first build log",
        description: "Only journaled time counts toward review. Each entry captures the tracked time since your last one. Write one to move on.",
      },
      requireAction: "journal",
      waitForElement: 5000,
    },
    {
      element: TOUR_SELECTORS.ticketStub,
      popover: {
        title: "Ship it when ready",
        description: "Drag down the dotted line to tear the stub. This is only practice: nothing is submitted, the stub resets itself, and tearing moves you on.",
      },
      waitForElement: 5000,
    },
    {
      popover: {
        title: "Stuck on anything",
        description: "Come say hi in #embassy on Slack or email passports@hackclub.com. We would love to hear from you.",
      },
    },
    {
      popover: {
        title: "You are set",
        description: "That is the whole loop: project, build log, ship. The tour is over.",
      },
    },
  ];
}
