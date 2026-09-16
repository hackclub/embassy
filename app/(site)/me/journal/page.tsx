import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import JournalEntryRow from "../JournalEntryRow";
import LogComposer from "../LogComposer";
import MeSection from "../skin/MeSection";
import PixelButton from "../skin/PixelButton";

export default async function JournalPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const [entries, projects] = await Promise.all([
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
        project: { select: { id: true, title: true } },
      },
    }),
    prisma.project.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true },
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
  }));

  return (
    <MeSection>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-pixel-hackers text-3xl leading-tight sm:text-4xl">
            Build log
          </h1>
          <p className="mt-2 font-inconsolata text-xs font-bold uppercase tracking-[0.15em] text-pix-ink/65">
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
          <PixelButton href="/me/projects">go to projects</PixelButton>
        </div>
      ) : (
        <>
          <div className="mb-6">
            <LogComposer projects={projects} />
          </div>
          {entryData.length === 0 ? (
          <div className="pix-card px-4 py-12 text-center">
            <p className="text-pix-ink/60">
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
                />
              ))}
            </ul>
          )}
        </>
      )}
    </MeSection>
  );
}
