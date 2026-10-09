import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import ProjectCard from "./ProjectCard";
import NewProjectButton from "./NewProjectButton";
import MeTabs from "./MeTabs";
import { pickGreeting } from "@/lib/pixel/greeting";

import {
  toProjectCardData,
  attachGithubMeta,
  attachHackatimeStats,
} from "./projectData";
import MessageEnvelope from "./MessageEnvelope";
import ShipProjectPanel from "./ShipProjectPanel";
import { collectAllNotices } from "./noticeModel";

function lapseNotice(status: string): string {
  switch (status) {
    case "denied":
      return "You cancelled the Lapse connection. Nothing was changed.";
    case "state_mismatch":
      return "That Lapse link expired before it finished. Try connecting again.";
    case "token_error":
      return "Lapse didn't complete the sign-in. Try connecting again.";
    case "already_linked":
      return "That Lapse account is already linked to another maker.";
    case "unconfigured":
      return "Lapse linking is not set up in this environment yet. The keys are still placeholders.";
    default:
      return "Try connecting Lapse again.";
  }
}

export default async function MeHome({
  searchParams,
}: {
  searchParams: Promise<{ hackatime?: string; lapse?: string; created?: string; ship?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { hackatime, lapse, created, ship } = await searchParams;
  const showShip = Boolean(ship) || hackatime === "linked";

  const [dbUser, projects] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { name: true, displayName: true },
    }),
    prisma.project.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      include: {
        journalEntries: {
          orderBy: { entryDate: "desc" },
          select: {
            id: true,
            title: true,
            content: true,
            entryDate: true,
            lapseIds: true,
            lapseEvidence: true,
          },
        },
        submissions: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            status: true,
            reviewReason: true,
            hackatimeHours: true,
            ariSendError: true,
            creditsAwarded: true,
            ariDecision: true,
            unifiedError: true,
          },
        },
      },
    }),
  ]);
  const projectCount = projects.length;

  const cardData = projects.map(toProjectCardData);
  const [withGithub, withHackatime] = await Promise.all([
    attachGithubMeta(cardData),
    attachHackatimeStats(cardData, user.id),
  ]);
  const projectCards = cardData.map((base, i) => ({
    ...base,
    ...withGithub[i],
    ...withHackatime[i],
  }));

  const selfName = dbUser?.displayName ?? dbUser?.name ?? null;
  const firstName = selfName ? (selfName.split(" ")[0] ?? null) : null;

  const noticeGroups = collectAllNotices(projectCards);

  return (
    <>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <h1 className="font-pixel-hackers noselect text-4xl leading-[0.9] text-govuk-black sm:text-5xl lg:text-6xl">
          {pickGreeting(new Date(), firstName)}
        </h1>
      </header>

      <MeTabs tone="cream" />

      {lapse === "linked" && (
        <div
          className="mb-6 border-l-4 border-govuk-green bg-govuk-grey-1 px-4 py-3"
          role="alert"
        >
          <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-green">
            Lapse linked
          </p>
          <p className="text-sm text-govuk-black">
            Your timelapses are ready to attach to journals.
          </p>
        </div>
      )}
      {lapse === "unlinked" && (
        <div
          className="mb-6 border-l-4 border-govuk-red bg-govuk-grey-1 px-4 py-3"
          role="alert"
        >
          <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-red">
            Lapse unlinked
          </p>
          <p className="text-sm text-govuk-black">
            Your Lapse account has been disconnected.
          </p>
        </div>
      )}
      {lapse && lapse !== "linked" && lapse !== "unlinked" && (
        <div
          className="mb-6 border-l-4 border-govuk-red bg-govuk-grey-1 px-4 py-3"
          role="alert"
        >
          <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-red">
            Lapse not connected
          </p>
          <p className="text-sm text-govuk-black">{lapseNotice(lapse)}</p>
        </div>
      )}
      {hackatime === "unlinked" && (
        <div
          className="mb-6 border-l-4 border-govuk-red bg-govuk-grey-1 px-4 py-3"
          role="alert"
        >
          <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-red">
            Hackatime unlinked
          </p>
          <p className="text-sm text-govuk-black">
            Your Hackatime account has been disconnected.
          </p>
        </div>
      )}

      {showShip && <ShipProjectPanel />}

      {!showShip && (
      <section aria-label="Your projects" className="relative mt-2">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h2 className="font-pixel-hackers text-3xl leading-none text-govuk-black sm:text-4xl">
            Your projects
          </h2>
          <div className="me-primary-actions flex flex-wrap items-center gap-3">
            <MessageEnvelope groups={noticeGroups} />
            <NewProjectButton />
          </div>
        </div>
        <div>
          {projectCount === 0 ? (
            <div className="mb-6 border-l-4 border-govuk-grey-4 bg-govuk-grey-1 px-4 py-5">
              <p className="font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-govuk-black">
                Nothing here yet
              </p>
              <p className="mt-1 max-w-prose text-sm text-govuk-black">
                A project is what you submit for review, and your Hackatime time
                is claimed against it. Create one to get started.
              </p>
              <div className="mt-4 max-w-sm">
                <NewProjectButton variant="tile" />
              </div>
            </div>
          ) : (
            <div className="grid min-w-0 gap-5 lg:grid-cols-2">
              {projectCards.map((project) => (
                <ProjectCard key={project.id} project={project} justCreated={created === project.id} />
              ))}
            </div>
          )}
        </div>
      </section>
      )}
    </>
  );
}
