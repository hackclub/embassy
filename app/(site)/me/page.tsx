import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import ProjectCard from "./ProjectCard";
import NewProjectButton from "./NewProjectButton";
import MeTabs from "./MeTabs";
import PixelButton from "./skin/PixelButton";
import { pickGreeting } from "@/lib/pixel/greeting";
import { toProjectCardData, attachGithubMeta, attachHackatimeStats } from "./projectData";
import { SparkleIcon } from "./skin/PixelIcons";

// The Lapse callback reports failures through ?lapse=<status>; every one of
// them needs to say something, otherwise a failed link looks like a no-op.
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

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { hackatimeUid: true, name: true },
  });
  const linked = Boolean(dbUser?.hackatimeUid);

  const projects = await prisma.project.findMany({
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
          ariPhase: true,
          ariSendError: true,
        },
      },
    },
  });

  const projectCount = projects.length;

  const projectCards = await attachHackatimeStats(
    await attachGithubMeta(projects.map(toProjectCardData)),
    user.id,
  );

  const firstName = dbUser?.name ? (dbUser.name.split(" ")[0] ?? null) : null;

  return (
    <>
      <header className="mb-6 flex flex-col items-start gap-3">
        <h1 className="font-pixel-hackers noselect text-4xl leading-[0.9] text-black sm:text-5xl lg:text-6xl">
          {pickGreeting(new Date(), firstName)}
        </h1>
      </header>

      <MeTabs tone="cream" />

          {hackatime === "linked" && (
            <div
              className="mb-6 border-2 border-pix-purple bg-pix-purple/10 px-4 py-3"
              role="alert"
            >
              <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-pix-purple">
                Hackatime linked
              </p>
              <p className="text-sm text-black/70">
                Your credits are ready to spend in the shop.
              </p>
            </div>
          )}
          {lapse === "linked" && (
            <div
              className="mb-6 border-2 border-pix-purple bg-pix-purple/10 px-4 py-3"
              role="alert"
            >
              <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-pix-purple">
                Lapse linked
              </p>
              <p className="text-sm text-black/70">
                Your timelapses are ready to attach to journals.
              </p>
            </div>
          )}
          {lapse === "unlinked" && (
            <div
              className="mb-6 border-2 border-pix-magenta bg-pix-magenta/10 px-4 py-3"
              role="alert"
            >
              <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-pix-magenta">
                Lapse unlinked
              </p>
              <p className="text-sm text-black/70">
                Your Lapse account has been disconnected.
              </p>
            </div>
          )}
          {lapse && lapse !== "linked" && lapse !== "unlinked" && (
            <div
              className="mb-6 border-2 border-pix-magenta bg-pix-magenta/10 px-4 py-3"
              role="alert"
            >
              <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-pix-magenta">
                Lapse not connected
              </p>
              <p className="text-sm text-black/70">{lapseNotice(lapse)}</p>
            </div>
          )}
          {hackatime === "unlinked" && (
            <div
              className="mb-6 border-2 border-pix-magenta bg-pix-magenta/10 px-4 py-3"
              role="alert"
            >
              <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-pix-magenta">
                Hackatime unlinked
              </p>
              <p className="text-sm text-black/70">
                Your Hackatime account has been disconnected.
              </p>
            </div>
          )}

          <section aria-label="Your projects" className="relative mt-2">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
              <h2 className="font-pixel-hackers text-3xl leading-none text-black sm:text-4xl">
                Your projects
              </h2>
              <div className="me-primary-actions flex flex-wrap items-center gap-3">
                {!linked && (
                  <PixelButton
                    href="/api/hackatime/authorize"
                    cols={8}
                    count={28}
                  >
                    link hackatime
                  </PixelButton>
                )}
                <NewProjectButton />
              </div>
            </div>
            <div>
              {projectCount === 0 ? (
                <div className="pix-card flex min-h-[240px] flex-col items-center justify-center px-6 py-14 text-center">
                  <SparkleIcon className="mb-3 h-5 w-5 text-pix-yellow" />
                  <h3 className="font-pixel-hackers text-3xl leading-tight text-pix-ink sm:text-4xl">
                    nothing built yet
                  </h3>
                  <p className="mx-auto mt-4 max-w-sm text-base font-semibold leading-relaxed text-pix-ink/70">
                    This is where everything you make shows up. Hit{" "}
                    <span className="text-pix-yellow">+ new project</span> to
                    start keeping a build journal.
                  </p>
                </div>
              ) : (
                <div className="grid min-w-0 gap-5 sm:grid-cols-2">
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
