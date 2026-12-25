import { avatarCacheKey, resolveAvatarSource } from "@/lib/avatar";
import logger from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";

export async function dropKeptAvatar(userId: string): Promise<void> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { image: true, slackId: true },
    });
    const source = user ? resolveAvatarSource(user) : null;
    if (!user?.slackId || !source) return;
    await redis.del(avatarCacheKey(user.slackId, source));
  } catch (error) {
    logger.warn(
      { userId, err: error instanceof Error ? error.message : String(error) },
      "avatar_cache_drop_failed",
    );
  }
}
