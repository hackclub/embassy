import { getCurrentUserWithRole } from "@/lib/org";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import Eyebrow from "../Eyebrow";
import ExploreFeed from "./ExploreFeed";
import ExploreFilter from "./ExploreFilter";
import { parseExploreSort } from "./exploreData";
import { loadViewerPage } from "./votes";
import ZineMarquee from "./ZineMarquee";
import { listExploreZines } from "./zineData";
import MakerSuggestions from "./MakerSuggestions";
import { suggestedMakers } from "@/lib/profile/suggestedMakers";

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string | string[]; sort?: string | string[] }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const params = await searchParams;
  const following = params.filter === "following";
  const sort = parseExploreSort(params.sort);
  const [firstPage, zines, suggested] = await Promise.all([
    loadViewerPage(user.id, { following, sort, cursor: null }),
    listExploreZines(),
    following ? suggestedMakers(user.id) : [],
  ]);
  const empty = firstPage.projects.length === 0;

  return (
    <>
      <MeNav />

      <MeHeader title="Explore" subtitle="see what everyone else shipped" />

      <ZineMarquee zines={zines} />

      <ExploreFilter following={following} sort={sort} />

      {/* one row once there is a feed to look at */}
      {following && <MakerSuggestions makers={empty ? suggested : suggested.slice(0, 3)} />}

      {!(empty && suggested.length > 0) && (
        <Eyebrow>{following ? "from makers you follow" : "all projects"}</Eyebrow>
      )}

      {!empty ? (
        // the feed keeps its own list, so a new follow has to start it again
        <ExploreFeed
          key={`${sort}.${following ? firstPage.projects.map((project) => project.id).join() : "all"}`}
          initialPage={firstPage}
          following={following}
          sort={sort}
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
