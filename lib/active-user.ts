import { getCurrentUser } from "@/lib/org";
import { prisma } from "@/lib/prisma";

// the session callbacks fail open on lookup errors, so state-changing paths recheck here
export async function getActiveUser() {
  const user = await getCurrentUser();
  if (!user) return null;
  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { bannedAt: true }
  });
  if (!dbUser || dbUser.bannedAt) return null;
  return user;
}
