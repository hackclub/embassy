import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { isLapseConfigured } from "@/lib/lapse";
import { asLapseEvidence } from "@/lib/journal-lapse";
import JournalEntryRow from "../JournalEntryRow";
import LogComposer from "../LogComposer";
import MeTabs from "../MeTabs";
import PixelButton from "../skin/PixelButton";

export default async function JournalPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const [entries, projects, dbUser] = await Promise.all([
    prisma.journalEntry.findMany({
      where: { userId: user.id },
      orderBy: { entryDate: "desc" },
      select: {
        id: true,
        title: true,
        content: true,
        entryDate: true,
        projectId: true,
        imageUrls: true,
        lapseIds: true,
        lapseEvidence: true,
        capturedSeconds: true,
        project: { select: { id: true, title: true } },
      },
    }),
    prisma.project.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true },
    }),
    prisma.user.findUnique({
      where: { id: user.id },
      select: { lapseUid: true },
    }),
  ]);

  const entryData = entries.map((e) => ({
    id: e.id,
    title: e.title,
    content: e.content,
    entryDate: e.entryDate.toISOString(),
    projectId: e.projectId,
    project: e.project ? { id: e.project.id, title: e.project.title } : null,
    imageUrls: e.imageUrls,
    lapseIds: e.lapseIds,
    lapseEvidence: asLapseEvidence(e.lapseEvidence),
    capturedSeconds: e.capturedSeconds,
  }));

  const lapseConnected = Boolean(dbUser?.lapseUid);
  const lapseAvailable = isLapseConfigured();
  const allAttachedLapseIds = entryData.flatMap((e) => e.lapseIds);

  return (
    <>
      <MeTabs tone="cream" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-pixel-hackers text-3xl leading-tight text-black sm:text-4xl">
            Build log
          </h1>
          <p className="mt-2 font-inconsolata text-xs font-bold uppercase tracking-[0.15em] text-black/60">
            {entries.length}{" "}
            {entries.length === 1 ? "entry" : "entries"} across{" "}
            {projects.length}{" "}
            {projects.length === 1 ? "project" : "projects"}
          </p>
        </div>
      </div>

      {projects.length === 0 ? (
        <div className="pix-card px-4 py-12 text-center">
          <p className="mx-auto mb-5 max-w-md text-pix-ink/60">
            Logs live on projects. Add a project first, then document it right
            here.
          </p>
          <PixelButton href="/me">go to projects</PixelButton>
        </div>
      ) : (
        <>
          {lapseConnected ? (
            <div className="mb-6 border-2 border-dashed border-black/25 px-4 py-3">
              <p className="font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-black">
                Lapse connected
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-black/70">
                <span>Attach timelapses as proof on any entry below.</span>
                <form method="post" action="/api/lapse/unlink">
                  <button type="submit" className="font-bold underline underline-offset-4">
                    Disconnect Lapse
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <div className="mb-6 border-2 border-dashed border-black/25 bg-pix-void px-4 py-3">
              <p className="font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-pix-ink">
                Attach lapses to your journals
              </p>
              <p className="mt-1 text-sm text-pix-ink/70">
                {lapseAvailable
                  ? "Connect Lapse, then scroll your timelapses and attach proof to any entry."
                  : "Lapse linking is being set up — journals will offer lapse attachments once keys are configured."}{" "}
                {lapseAvailable && (
                  <a href="/api/lapse/authorize" className="font-bold underline underline-offset-4">
                    Connect Lapse
                  </a>
                )}
              </p>
            </div>
          )}
          <div className="mb-6">
            <LogComposer projects={projects} takenLapseIds={allAttachedLapseIds} />
          </div>
          {entryData.length === 0 ? (
          <div className="border-2 border-dashed border-black/25 bg-white/60 px-4 py-12 text-center">
            <p className="text-black/60">
              Nothing logged yet. Your first devlog goes in above.
            </p>
          </div>
          ) : (
            <ul className="space-y-4" role="list">
              {entryData.map((entry) => (
                <JournalEntryRow
                  key={entry.id}
                  entry={entry}
                  projects={projects}
                  takenLapseIds={allAttachedLapseIds.filter(
                    (id) => !entry.lapseIds.includes(id),
                  )}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
