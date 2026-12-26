"use server";

import { getCurrentUserWithRole } from "@/lib/org";
import { parseExploreSort, type ExploreSort } from "./exploreData";
import { castProjectVote, loadViewerPage, type ViewerPage, type VoteResult } from "./votes";

export async function loadMoreExploreProjects(
  cursor: string,
  following = false,
  sort: ExploreSort = "newest",
): Promise<ViewerPage> {
  const user = await getCurrentUserWithRole();
  if (!user || typeof cursor !== "string") return { projects: [], nextCursor: null };
  return loadViewerPage(user.id, {
    following: following === true,
    sort: parseExploreSort(sort),
    cursor,
  });
}

export async function setProjectVote(projectId: string, voted: boolean): Promise<VoteResult> {
  return castProjectVote(projectId, voted);
}
