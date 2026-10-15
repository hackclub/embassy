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
