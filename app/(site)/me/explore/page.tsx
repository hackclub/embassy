import { getCurrentUserWithRole } from "@/lib/org";
import { suggestedMakers } from "@/lib/profile/suggestedMakers";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";
import ExploreFeed from "./ExploreFeed";
import MakerSuggestions from "./MakerSuggestions";
import { loadViewerPage } from "./votes";
import ZineMarquee from "./ZineMarquee";
import { listExploreZines } from "./zineData";

export default async function ExplorePage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const [firstPage, zines, makers] = await Promise.all([
    loadViewerPage(user.id),
    listExploreZines(),
    suggestedMakers(user.id),
  ]);

  return (
    <>
      <MeNav />

      <MeHeader title="Explore" subtitle="see what everyone else shipped" />

      <ZineMarquee zines={zines} />

      <MakerSuggestions makers={makers} />

      {firstPage.projects.length > 0 ? (
        <ExploreFeed initialPage={firstPage} />
      ) : (
        <p className="text-sm text-govuk-text-muted">nothing shipped yet, be the first</p>
      )}
    </>
  );
}
