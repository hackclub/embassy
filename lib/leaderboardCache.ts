import { revalidateTag } from "next/cache";
import { LEADERBOARD_TAG } from "@/lib/constants";

// the board names public pages, so it is dropped when a page goes private or changes its name
export function expireLeaderboard(): void {
  try {
    revalidateTag(LEADERBOARD_TAG, { expire: 0 });
  } catch {}
}
