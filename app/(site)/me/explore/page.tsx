import { getCurrentUserWithRole } from "@/lib/org";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import Eyebrow from "../Eyebrow";
import ExploreFeed from "./ExploreFeed";
import ExploreFilter from "./ExploreFilter";
import { listExploreProjects, listFollowingProjects } from "./exploreData";
import ZineMarquee from "./ZineMarquee";
import { listExploreZines } from "./zineData";
import MakerSuggestions from "./MakerSuggestions";
import { suggestedMakers } from "@/lib/profile/suggestedMakers";

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string | string[] }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const following = (await searchParams).filter === "following";
  const [firstPage, zines, suggested] = await Promise.all([
    following ? listFollowingProjects(user.id) : listExploreProjects(),
    listExploreZines(),
    following ? suggestedMakers(user.id) : [],
  ]);
  const empty = firstPage.projects.length === 0;

  return (
    <>
      <MeNav />

      <MeHeader title="Explore" subtitle="see what everyone else shipped" />

      <ZineMarquee zines={zines} />

      <ExploreFilter following={following} />

      {/* one row once there is a feed to look at */}
      {following && <MakerSuggestions makers={empty ? suggested : suggested.slice(0, 3)} />}

      {!(empty && suggested.length > 0) && (
        <Eyebrow>{following ? "from makers you follow" : "all projects"}</Eyebrow>
      )}

      {!empty ? (
        // the feed keeps its own list, so a new follow has to start it again
        <ExploreFeed
          key={following ? firstPage.projects.map((project) => project.id).join() : "all"}
          initialPage={firstPage}
          following={following}
        />
      ) : (
        suggested.length === 0 && (
          <p className="text-sm text-govuk-text-muted">
            {following ? "nothing yet. follow makers on their pages" : "nothing shipped yet, be the first"}
          </p>
        )
      )}
    </>
  );
}
