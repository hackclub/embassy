"use server";

import { getCurrentUserWithRole } from "@/lib/org";
import { castProjectVote, loadViewerPage, type ViewerPage, type VoteResult } from "./votes";

export async function loadMoreExploreProjects(cursor: string): Promise<ViewerPage> {
  const user = await getCurrentUserWithRole();
  if (!user || typeof cursor !== "string") return { projects: [], nextCursor: null };
  return loadViewerPage(user.id, cursor);
}

export async function setProjectVote(projectId: string, voted: boolean): Promise<VoteResult> {
  return castProjectVote(projectId, voted);
}
