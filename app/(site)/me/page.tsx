import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import ProjectCard from "./ProjectCard";
import NewProjectButton from "./NewProjectButton";
import { pickGreeting } from "@/lib/pixel/greeting";

import {
  toProjectCardData,
  attachGithubMeta,
  attachHackatimeStats,
} from "./projectData";
import MessageEnvelope from "./MessageEnvelope";
import ShipProjectPanel from "./ShipProjectPanel";
import { collectAllNotices } from "./noticeModel";
import { hackatimeLinkBanner } from "@/lib/hackatime-link-messages";

export default async function MeHome({
  searchParams,
}: {
  searchParams: Promise<{ hackatime?: string; created?: string; ship?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { hackatime, created, ship } = await searchParams;
  const showShip = Boolean(ship) || hackatime === "linked";
  const linkBanner = hackatime === "unlinked" ? undefined : hackatimeLinkBanner(hackatime);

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


      {linkBanner && (
        <div
          className={`govuk-notification-banner govuk-notification-banner--${linkBanner.variant}`}
          role="status"
        >
          <p className="text-base font-bold text-govuk-black">{linkBanner.title}</p>
          <p className="mt-1 text-sm text-govuk-black">{linkBanner.text}</p>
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
