import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import ProjectCard from "./ProjectCard";
import NewProjectButton from "./NewProjectButton";
import MeTabs from "./MeTabs";
import { pickGreeting } from "@/lib/pixel/greeting";
import { toProjectCardData, attachGithubMeta, attachHackatimeStats } from "./projectData";
import MessageEnvelope from "./MessageEnvelope";
import { collectAllNotices } from "./noticeModel";
import PixelButton from "./skin/PixelButton";
// The Lapse callback reports failures through ?lapse=<status>; every one needs a
// message, otherwise a failed link looks like a no-op.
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

  // Independent reads: the user's Hackatime linkage and their projects have no
  // bearing on each other.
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
            // Read so the ProjectCard can tell the maker that an approved
            // project never reached Unified. Without this the project reads as
            // done while the programme has no record of it existing.
            unifiedError: true,
          },
        },
      },
    }),
  ]);
  const linked = Boolean(dbUser?.hackatimeUid);

  const projectCount = projects.length;

  // Both enrichers are 1:1 maps over the same input cards, and neither reads
  // what the other produces: GitHub looks only at `githubUrl`, Hackatime only
  // at `hackatimeProjects`. They used to be awaited in series, so every repo
  // lookup had to finish before the Hackatime call could even start.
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

  // Titles of the projects the reviewer has come back on. This is the whole
  // "unread" signal, and it needs no stored state: there is no seen-at column
  // anywhere in the schema, and a Notification model for this would be a
  // notification system nobody asked for. It self-clears instead — resubmitting
  // moves the latest submission back to SUBMITTED, so a decision waits on the
  // maker exactly as long as it is actionable and then stops. CONTEXT.md R11: a
  // maker who can't tell a decision landed ends up DMing the orgs instead.
  const awaitingTitles = projects
    .filter((p) => p.submissions[0]?.status === "REJECTED")
    .map((p) => p.title);

  // Every message on every ticket, collected here rather than per card. This is
  // why the envelope is one button and not one per card: the page already has
  // every project's data in hand at this point, so the whole set costs one pass
  // and zero extra queries. Only server-derived notices land here — a submit
  // receipt or a retry result is client state produced by the maker seconds ago
  // and stays with the control that produced it (see ./noticeModel).
  const noticeGroups = collectAllNotices(projectCards);

  return (
    <>
      {/* The greeting row, with the envelope in its corner. One control for every
          message on the page: the maker cannot tell which ticket a message
          belongs to from a stamp in each card's corner (CONTEXT.md R11), and this
          is the one place that can name all of them. Renders nothing at all when
          there is nothing waiting. */}
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <h1 className="font-pixel-hackers noselect text-4xl leading-[0.9] text-black sm:text-5xl lg:text-6xl">
          {pickGreeting(new Date(), firstName)}
        </h1>
        <MessageEnvelope groups={noticeGroups} />
      </header>

      <MeTabs tone="cream" />

      {/* One line, only when something is actually waiting, and it names the
          project rather than counting anything. Deliberately not role="alert":
          this is not an error and it must not shout. It is here so a maker who
          closed the tab can tell a decision landed without DMing the orgs
          (CONTEXT.md R11). It goes away by itself once they resubmit. */}
      {awaitingTitles.length > 0 && (
        <div className="mt-6 border-2 border-dashed border-pix-purple/70 bg-pix-purple/5 px-4 py-3">
          <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-pix-purple">
            {awaitingTitles.length === 1 ? "One decision waiting" : "Decisions waiting"}
          </p>
          <p className="text-sm text-black/70">
            {awaitingTitles.length === 1
              ? `“${awaitingTitles[0]}” came back from the reviewer. Their note is on the ticket — have a read.`
              : `${awaitingTitles.length} projects came back from the reviewer. Their notes are on the tickets — have a read.`}
          </p>
        </div>
      )}
      {/* This banner and the envelope above it are not two copies of one thing.
          This one is prose that survives a reload and names the projects; the
          envelope is the route to the note itself, and it also carries the two
          faults a card cannot show. Either can go without losing anything the
          other has. */}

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
        {/* One column until there is genuinely room for two. Two columns at the `sm`
            breakpoint squeezed each pass to ~300px, which broke the
            boarding-pass layout. */}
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
