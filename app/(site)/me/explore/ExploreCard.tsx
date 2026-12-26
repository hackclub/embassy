import MakerLink from "../MakerLink";
import { formatTrackedHours } from "../ProjectCard";
import ProjectTile from "../ProjectTile";
import { tagPlainClass } from "../cardFinish";
import VoteArrow from "./VoteArrow";
import VoteButton from "./VoteButton";
import type { ViewerProject } from "./votes";

export default function ExploreCard({ project }: { project: ViewerProject }) {
  return (
    <ProjectTile
      className="min-w-0"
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
          {/* above the card's own link, so a tap on the name opens the maker */}
          <MakerLink handle={project.authorHandle} className="relative z-10 min-w-0 truncate">
            by @{project.author}
          </MakerLink>
          {project.canVote ? (
            <VoteButton
              projectId={project.id}
              title={project.title}
              initialVoted={project.voted}
              initialVotes={project.votes}
            />
          ) : (
            <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
              <VoteArrow />
              {project.votes}
              <span className="sr-only">{project.votes === 1 ? " upvote" : " upvotes"}</span>
            </span>
          )}
        </>
      }
    />
  );
}
