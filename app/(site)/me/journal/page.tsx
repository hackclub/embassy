import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import JournalEntryRow from "../JournalEntryRow";
import LogComposer from "../LogComposer";
import MeTabs from "../MeTabs";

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
        capturedSeconds: true,
        project: {
          select: {
            id: true,
            title: true,
            submissions: {
              where: { status: "ACCEPTED" },
              select: { id: true },
              take: 1,
            },
          },
        },
      },
    }),
    prisma.project.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        submissions: {
          where: { status: "ACCEPTED" },
          select: { id: true },
          take: 1,
        },
      },
    }),
  ]);

  const entryData = entries.map((e) => ({
    id: e.id,
    title: e.title,
    content: e.content,
    entryDate: e.entryDate.toISOString(),
    projectId: e.projectId,
    project: e.project
      ? {
          id: e.project.id,
          title: e.project.title,
          approved: e.project.submissions.length > 0,
        }
      : null,
    imageUrls: e.imageUrls,
    capturedSeconds: e.capturedSeconds,
  }));

  // An approved project's build log is closed, so it is not offered as a
  // destination for a new entry or for moving an old one.
  const openProjects = projects
    .filter((p) => p.submissions.length === 0)
    .map(({ id, title }) => ({ id, title }));

  return (
    <>
      <MeTabs tone="cream" />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-pixel-hackers text-3xl leading-tight text-govuk-black sm:text-4xl">
            Build log
          </h1>
          <p className="mt-2 font-inconsolata text-xs font-bold uppercase tracking-[0.15em] text-govuk-text-muted">
            {entries.length}{" "}
            {entries.length === 1 ? "entry" : "entries"} across{" "}
            {projects.length}{" "}
            {projects.length === 1 ? "project" : "projects"}
          </p>
        </div>
      </div>

      {projects.length === 0 ? (
        <div className="mb-6 border-l-4 border-govuk-grey-4 bg-govuk-grey-1 px-4 py-5">
          <p className="font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-govuk-black">
            No projects yet
          </p>
          <p className="mt-1 text-sm text-govuk-black">
            Create a project first. Every build log entry belongs to one.{" "}
            <a
              href="/me"
              className="font-bold text-govuk-blue underline underline-offset-4 hover:text-govuk-blue-hover"
            >
              Add your first project
            </a>
          </p>
        </div>
      ) : (
        <>
          {openProjects.length === 0 ? (
            <div className="mb-6 border-l-4 border-govuk-grey-4 bg-govuk-grey-1 px-4 py-5">
              <p className="font-inconsolata text-xs font-bold uppercase tracking-[0.12em] text-govuk-black">
                Every project is approved
              </p>
              <p className="mt-1 text-sm text-govuk-black">
                Approved projects have closed build logs, so their entries are
                final. Start a new project to keep journalling.
              </p>
            </div>
          ) : (
            <div className="mb-6">
              <LogComposer projects={openProjects} />
            </div>
          )}
          {entryData.length === 0 ? (
            <p className="jrnl-empty">
              No entries yet. Write one above to start your streak.
            </p>
          ) : (
            <ul className="space-y-4" role="list">
              {entryData.map((entry) => (
                <JournalEntryRow
                  key={entry.id}
                  entry={entry}
                  projects={openProjects}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
