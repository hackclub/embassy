import { cache } from "react";
import { fetchSlackDisplayName } from "@/lib/slack-avatar";
import { prisma } from "@/lib/prisma";
import { loadWrapped } from "../../loadWrapped";
import { demoShareCode, userIdFromShareCode } from "../../shareCode";
import { demoWrappedStats } from "../../wrappedDemo";
import type { WrappedStats } from "../../wrappedStats";

export type SharedWrapped = { stats: WrappedStats; ownerName: string | null };

// only the slack display name is public, never the real auth name
export const loadShared = cache(async (code: string): Promise<SharedWrapped | null> => {
  if (code === demoShareCode) {
    return process.env.NODE_ENV === "production"
      ? null
      : { stats: demoWrappedStats("full"), ownerName: "demo maker" };
  }
  const userId = userIdFromShareCode(code);
  if (!userId) return null;
  const owner = await prisma.user.findUnique({
    where: { id: userId },
    select: { slackId: true, bannedAt: true }
  });
  if (!owner || owner.bannedAt) return null;
  const [stats, ownerName] = await Promise.all([
    loadWrapped(userId),
    fetchSlackDisplayName(owner.slackId)
  ]);
  return { stats, ownerName };
});
