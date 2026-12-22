"use server";

import { getCurrentUserWithRole } from "@/lib/org";
import { listExploreProjects, listFollowingProjects, type ExplorePage } from "./exploreData";

export async function loadMoreExploreProjects(
  cursor: string,
  following = false,
): Promise<ExplorePage> {
  const user = await getCurrentUserWithRole();
  if (!user) return { projects: [], nextCursor: null };
  return following ? listFollowingProjects(user.id, cursor) : listExploreProjects(cursor);
}
