import { getCurrentUserWithRole } from "@/lib/org";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import Eyebrow from "../Eyebrow";
import ExploreFeed from "./ExploreFeed";
import { listExploreProjects } from "./exploreData";
import ZineMarquee from "./ZineMarquee";
import { listExploreZines } from "./zineData";

export default async function ExplorePage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const [firstPage, zines] = await Promise.all([
    listExploreProjects(),
    listExploreZines(),
  ]);

  return (
    <>
      <MeNav />

      <MeHeader title="Explore" subtitle="see what everyone else shipped" />

      <ZineMarquee zines={zines} />

      <Eyebrow>all projects</Eyebrow>

      {firstPage.projects.length === 0 ? (
        <p className="text-sm text-govuk-text-muted">
          nothing shipped yet, be the first
        </p>
      ) : (
        <ExploreFeed initialPage={firstPage} />
      )}
    </>
  );
}
