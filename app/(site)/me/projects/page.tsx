import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { isAriEnabled } from "@/lib/ari";
import ProjectCard from "../ProjectCard";
import NewProjectButton from "../NewProjectButton";
import MeSection from "../skin/MeSection";
import { toProjectCardData, attachGithubMeta } from "../projectData";

export default async function ProjectsPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const projects = await prisma.project.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    include: {
      journalEntries: {
        orderBy: { entryDate: "desc" },
        select: { id: true, title: true, content: true, entryDate: true, imageUrls: true },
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

  const ariEnabled = isAriEnabled();
  const projectCards = (await attachGithubMeta(projects.map(toProjectCardData))).map(
    (c) => ({ ...c, ariEnabled }),
  );
  const projectOptions = projects.map((p) => ({ id: p.id, title: p.title }));

  return (
    <MeSection>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-pixel-hackers text-3xl leading-tight sm:text-4xl">
          Your projects
        </h1>
        {projectCards.length > 0 && <NewProjectButton />}
      </div>

      {projectCards.length === 0 ? (
        <div className="pix-card flex flex-col items-center gap-5 px-4 py-12 text-center">
          <p className="max-w-sm text-base font-semibold text-pix-ink/60">
            No projects yet. Add one to start keeping a build journal.
          </p>
          <NewProjectButton />
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          {projectCards.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              projects={projectOptions}
            />
          ))}
        </div>
      )}
    </MeSection>
  );
}
