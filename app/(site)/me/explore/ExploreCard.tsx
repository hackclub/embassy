import { formatTrackedHours } from "../ProjectCard";
import ProjectTile from "../ProjectTile";
import { tagPlainClass } from "../cardFinish";
import type { ExploreProject } from "./exploreData";

export default function ExploreCard({ project }: { project: ExploreProject }) {
  return (
    <ProjectTile
      title={project.title}
      href={project.demoUrl ?? project.githubUrl}
      external
      thumbnailUrl={project.thumbnailUrl}
      description={project.description}
      hours={formatTrackedHours(project.hours)}
      tag={
        project.track === "hardware" && (
          <span className={`rounded px-2 py-0.5 text-xs font-medium ${tagPlainClass}`}>
            Hardware
          </span>
        )
      }
      footer={
        <>
          <span className="min-w-0 truncate">by @{project.author}</span>
          <span className="shrink-0 tabular-nums">
            <span aria-hidden="true">⇧ </span>
            {project.votes}
            <span className="sr-only">{project.votes === 1 ? " upvote" : " upvotes"}</span>
          </span>
        </>
      }
    />
  );
}
