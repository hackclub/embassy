import { getCurrentUserWithRole } from "@/lib/org";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import Eyebrow from "../Eyebrow";
import ExploreFeed from "./ExploreFeed";
import ExploreFilter from "./ExploreFilter";
import { listExploreProjects, listFollowingProjects } from "./exploreData";
import ZineMarquee from "./ZineMarquee";
import { listExploreZines } from "./zineData";

export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string | string[] }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const following = (await searchParams).filter === "following";
  const [firstPage, zines] = await Promise.all([
    following ? listFollowingProjects(user.id) : listExploreProjects(),
    listExploreZines(),
  ]);

  return (
    <>
      <MeNav />

      <MeHeader title="Explore" subtitle="see what everyone else shipped" />

      <ZineMarquee zines={zines} />

      <ExploreFilter following={following} />

      <Eyebrow>{following ? "from makers you follow" : "all projects"}</Eyebrow>

      {firstPage.projects.length === 0 ? (
        <p className="text-sm text-govuk-text-muted">
          {following ? "nothing yet. follow makers on their pages" : "nothing shipped yet, be the first"}
        </p>
      ) : (
        <ExploreFeed key={String(following)} initialPage={firstPage} following={following} />
      )}
    </>
  );
}
