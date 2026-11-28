"use server";

import { getCurrentUserWithRole } from "@/lib/org";
import { listExploreProjects, type ExplorePage } from "./exploreData";

export async function loadMoreExploreProjects(
  cursor: string,
): Promise<ExplorePage> {
  const user = await getCurrentUserWithRole();
  if (!user) return { projects: [], nextCursor: null };
  return listExploreProjects(cursor);
}
