import { Suspense } from "react";
import { getCurrentUserWithRole } from "@/lib/org";
import ProjectCard from "../ProjectCard";
import PilotCompanion from "../home/PilotCompanion";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import MeNotice from "../MeNotice";
import { loadProjectCards } from "../loadProjectCards";
import NewProjectCard from "../NewProjectCard";
import ProjectGrid from "../ProjectGrid";
import { hackatimeLinkBanner } from "@/lib/hackatime-link-messages";

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{
    hackatime?: string;
    created?: string;
  }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { hackatime, created } = await searchParams;
  const linkBanner =
    hackatime === "unlinked" ? undefined : hackatimeLinkBanner(hackatime);

  const projectCards = await loadProjectCards(user.id);

  return (
    <>
      <MeNav />

      <MeHeader title="Projects" />

      {linkBanner && (
        <MeNotice
          title={linkBanner.title}
          text={linkBanner.text}
          alert={linkBanner.variant === "error"}
        />
      )}

      {hackatime === "unlinked" && (
        <MeNotice
          title="Hackatime unlinked"
          text="your Hackatime account has been disconnected."
          alert
        />
      )}

      <Suspense fallback={null}>
        <PilotCompanion userId={user.id} currentPath="/me/projects" />
      </Suspense>

      <section aria-label="Your projects" className="relative max-sm:pb-72">
        <ProjectGrid>
          {projectCards.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              justCreated={created === project.id}
            />
          ))}
          <NewProjectCard />
        </ProjectGrid>
      </section>
    </>
  );
}
