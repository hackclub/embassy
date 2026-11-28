import { getCurrentUserWithRole } from "@/lib/org";
import ProjectCard from "../ProjectCard";
import MakerTour from "../MakerTour";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import MeNotice from "../MeNotice";
import Eyebrow from "../Eyebrow";
import StreakBar from "../StreakBar";
import { loadProjectCards } from "../loadProjectCards";
import MessageEnvelope from "../MessageEnvelope";
import NewProjectCard from "../NewProjectCard";
import ProjectGrid from "../ProjectGrid";
import { collectAllNotices } from "../noticeModel";
import { hackatimeLinkBanner } from "@/lib/hackatime-link-messages";

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{
    hackatime?: string;
    created?: string;
    tour?: string;
  }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { hackatime, created, tour } = await searchParams;
  const linkBanner =
    hackatime === "unlinked" ? undefined : hackatimeLinkBanner(hackatime);

  const projectCards = await loadProjectCards(user.id);
  const projectCount = projectCards.length;

  const noticeGroups = collectAllNotices(projectCards);

  return (
    <>
      <StreakBar userId={user.id} />

      <MeHeader title="Projects" subtitle="build it, log it, ship it">
        <div className="me-primary-actions flex flex-wrap items-center gap-3">
          <MessageEnvelope groups={noticeGroups} />
        </div>
      </MeHeader>

      <MeNav />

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

      {process.env.NEXT_PUBLIC_MAKER_TOUR === "true" && (
        <MakerTour
          projectCount={projectCount}
          autoStart={projectCount === 0}
          forceStart={tour === "1"}
        />
      )}

      <section aria-label="Your projects" className="relative mt-2">
        <Eyebrow>
          {projectCount} {projectCount === 1 ? "project" : "projects"}
        </Eyebrow>
        <div>
          <ProjectGrid>
            <NewProjectCard />
            {projectCards.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                justCreated={created === project.id}
              />
            ))}
          </ProjectGrid>
        </div>
      </section>
    </>
  );
}
