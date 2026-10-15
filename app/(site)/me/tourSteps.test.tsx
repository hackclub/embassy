import { describe, expect, test, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({ push() {} }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/me",
  redirect() { throw new Error("unexpected redirect"); },
}));

const { default: NewProjectButton } = await import("./NewProjectButton");
const ProjectCardModule = await import("./ProjectCard");
const ProjectCard = ProjectCardModule.default;
type ProjectCardData = ProjectCardModule.ProjectCardData;
const { default: TicketStub } = await import("./TicketStub");


function card(): ProjectCardData {
  return {
    id: "p1",
    title: "Kyoumi",
    description: null,
    githubUrl: null,
    demoUrl: null,
    hackatimeProjects: ["kyoumi"],
    aiDeclaration: null,
    thumbnailUrl: null,
    track: "software",
    submissionStatus: null,
    reviewReason: null,
    hackatimeHours: 0,
    ariSendError: null,
    creditsAwarded: null,
    ariDecision: null,
    unifiedError: null,
    journalClosed: false,
    journalEntries: [],
  };
}

describe("tour targets", () => {
  test("the create button carries its tour selector", () => {
    expect(renderToStaticMarkup(<NewProjectButton />)).toContain('data-tour="new-project"');
  });

  test("the build log opener carries its tour selector", () => {
    expect(renderToStaticMarkup(<ProjectCard project={card()} />)).toContain('data-tour="open-journal"');
  });

  test("the ticket stub carries its tour selector", () => {
    const html = renderToStaticMarkup(
      <TicketStub title="Kyoumi" pending={false} onCut={() => {}} />,
    );
    expect(html).toContain('data-tour="ticket-stub"');
  });
});

describe("buildTourSteps", () => {
  test("it returns five steps in maker order", async () => {
    const { buildTourSteps } = await import("./tourSteps");
    const titles = buildTourSteps().map((s) => s.popover?.title);
    expect(titles).toEqual([
      "Make your first project",
      "Write your first build log",
      "Ship it when ready",
      "Stuck on anything",
      "You are set",
    ]);
  });

  test("only the first two steps demand a real action", async () => {
    const { buildTourSteps } = await import("./tourSteps");
    const steps = buildTourSteps();
    expect(steps[0]?.requireAction).toBe("project");
    expect(steps[1]?.requireAction).toBe("journal");
    expect(steps[2]?.requireAction).toBeUndefined();
  });

  test("the dismissal flag is stable", async () => {
    const { TOUR_DONE_FLAG } = await import("./tourSteps");
    expect(TOUR_DONE_FLAG).toBe("embassy-tour-done");
  });
});
