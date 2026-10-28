import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import ProjectCard from "./ProjectCard";
import NewProjectButton from "./NewProjectButton";
import MakerTour from "./MakerTour";
import MeTabs from "./MeTabs";
import { pickGreeting } from "@/lib/pixel/greeting";

import {
  toProjectCardData,
  attachGithubMeta,
  attachHackatimeHours,
  attachSlackNames,
} from "./projectData";
import MessageEnvelope from "./MessageEnvelope";
import ShipProjectPanel from "./ShipProjectPanel";
import { collectAllNotices } from "./noticeModel";
import { hackatimeLinkBanner } from "@/lib/hackatime-link-messages";
import { submissionsOpen } from "@/lib/submissions-open";

export default async function MeHome({
  searchParams,
}: {
  searchParams: Promise<{
    hackatime?: string;
    created?: string;
    ship?: string;
    tour?: string;
  }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { hackatime, created, ship, tour } = await searchParams;
  const showShip = Boolean(ship) || hackatime === "linked";
  const linkBanner =
    hackatime === "unlinked" ? undefined : hackatimeLinkBanner(hackatime);

  const [dbUser, projects] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { name: true, displayName: true },
    }),
    prisma.project.findMany({
      where: {
        OR: [{ userId: user.id }, { members: { some: { userId: user.id } } }],
      },
      orderBy: { updatedAt: "desc" },
      include: {
        members: {
          include: {
            user: { select: { name: true, displayName: true, slackId: true } },
          },
        },
        hackatimeClaims: {
          select: { userId: true, name: true },
        },
        journalEntries: {
          orderBy: { entryDate: "desc" },
          select: {
            id: true,
            userId: true,
            title: true,
            content: true,
            entryDate: true,
            capturedSeconds: true,
            imageUrls: true,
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
  const journalCount = projects.reduce(
    (sum, p) => sum + p.journalEntries.length,
    0,
  );

  const cardData = projects.map((p) => toProjectCardData(p, user.id));
  const [withGithub, withTrackedHours] = await Promise.all([
    attachGithubMeta(cardData),
    attachHackatimeHours(cardData, user.id),
  ]);
  const withSlackNames = await attachSlackNames(withTrackedHours);
  const projectCards = withSlackNames.map((card, i) => {
    const github = withGithub[i]?.github;
    return github ? { ...card, github } : card;
  });

  const selfName = dbUser?.displayName ?? dbUser?.name ?? null;
  const firstName = selfName ? (selfName.split(" ")[0] ?? null) : null;

  const fraudHold = projectCards.some(
    (project) => project.submissionStatus === "FRAUD_REVIEW",
  );

  const noticeGroups = collectAllNotices(projectCards);

  return (
    <>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <h1 className="font-pixel-hackers noselect text-4xl leading-[0.9] text-govuk-black sm:text-5xl lg:text-6xl">
          {pickGreeting(new Date(), firstName)}
        </h1>
      </header>

      <MeTabs tone="cream" />

      {linkBanner && (
        <div
          className={`govuk-notification-banner govuk-notification-banner--${linkBanner.variant}`}
          role="status"
        >
          <p className="text-base font-bold text-govuk-black">
            {linkBanner.title}
          </p>
          <p className="mt-1 text-sm text-govuk-black">{linkBanner.text}</p>
        </div>
      )}

      {fraudHold && (
        <div
          className="govuk-notification-banner govuk-notification-banner--warning mb-6"
          role="status"
        >
          <p className="text-base font-bold text-govuk-black">
            Submissions paused
          </p>
          <p className="mt-1 text-sm text-govuk-black">
            A project on your account is in fraud review. You can submit again
            once it clears.
          </p>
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

      {process.env.NEXT_PUBLIC_MAKER_TOUR === "true" && (
        <MakerTour
          projectCount={projectCount}
          journalCount={journalCount}
          firstProjectId={projects[0]?.id ?? null}
          autoStart={projectCount === 0 || journalCount === 0}
          forceStart={tour === "1"}
        />
      )}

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
            {projectCount > 0 && (
              <div className="grid min-w-0 gap-5 lg:grid-cols-2">
                {projectCards.map((project) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    justCreated={created === project.id}
                    submissionsOpen={submissionsOpen()}
                    submissionsHeld={fraudHold}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
}
