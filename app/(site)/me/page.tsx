import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import ProjectCard from "./ProjectCard";
import NewProjectButton from "./NewProjectButton";
import MeTabs from "./MeTabs";
import { pickGreeting } from "@/lib/pixel/greeting";
import { Button } from "@/components/ui/button";
import { toProjectCardData, attachGithubMeta, attachHackatimeStats } from "./projectData";
import MessageEnvelope from "./MessageEnvelope";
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
      return "Lapse linking is not set up in this environment yet — the keys are still placeholders.";
    default:
      return "Try connecting Lapse again.";
  }
}

export default async function MeHome({
  searchParams,
}: {
  searchParams: Promise<{ hackatime?: string; lapse?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { hackatime, lapse } = await searchParams;

  const [dbUser, projects] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { hackatimeUid: true, name: true },
    }),
    prisma.project.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      include: {
        journalEntries: {
          orderBy: { entryDate: "desc" },
          select: { id: true, title: true, content: true, entryDate: true, lapseIds: true, lapseEvidence: true },
        },
        submissions: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            status: true,
            reviewReason: true,
            hackatimeHours: true,
            ariSendError: true,
            ariDecision: true,
            unifiedError: true,
          },
        },
      },
    }),
  ]);
  const linked = Boolean(dbUser?.hackatimeUid);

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

  const firstName = dbUser?.name ? (dbUser.name.split(" ")[0] ?? null) : null;

  const awaitingTitles = projects
    .filter((p) => p.submissions[0]?.status === "REJECTED")
    .map((p) => p.title);

  const noticeGroups = collectAllNotices(projectCards);

  return (
    <>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <h1 className="font-pixel-hackers noselect text-4xl leading-[0.9] text-govuk-black sm:text-5xl lg:text-6xl">
          {pickGreeting(new Date(), firstName)}
        </h1>
        <MessageEnvelope groups={noticeGroups} />
      </header>

      <MeTabs tone="cream" />

      {awaitingTitles.length > 0 && (
        <div className="mt-6 border-l-4 border-govuk-green bg-govuk-grey-1 px-4 py-3">
          <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-green">
            {awaitingTitles.length === 1 ? "One decision waiting" : "Decisions waiting"}
          </p>
          <p className="text-sm text-govuk-black">
            {awaitingTitles.length === 1
              ? `“${awaitingTitles[0]}” came back from the reviewer. Their note is on the ticket — have a read.`
              : `${awaitingTitles.length} projects came back from the reviewer. Their notes are on the tickets — have a read.`}
          </p>
        </div>
      )}

      {hackatime === "linked" && (
        <div
          className="mb-6 border-l-4 border-govuk-green bg-govuk-grey-1 px-4 py-3"
          role="alert"
        >
          <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-green">
            Hackatime linked
          </p>
          <p className="text-sm text-govuk-black">
            Your credits are ready to spend in the shop.
          </p>
        </div>
      )}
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

      <section aria-label="Your projects" className="relative mt-2">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <h2 className="font-pixel-hackers text-3xl leading-none text-govuk-black sm:text-4xl">
            Your projects
          </h2>
          <div className="me-primary-actions flex flex-wrap items-center gap-3">
            {!linked && (
              <Button
                render={<a href="/api/hackatime/authorize" />}
                className="bg-govuk-green text-govuk-white hover:bg-govuk-green-dark"
              >
                link hackatime
              </Button>
            )}
            <NewProjectButton />
          </div>
        </div>
        <div>
          {projectCount === 0 ? null : (
            <div className="grid min-w-0 gap-5 lg:grid-cols-2">
              {projectCards.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="mt-14">
        <div className="min-w-0">
        </div>
      </div>
    </>
  );
}
