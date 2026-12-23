import type { Prisma } from '../../generated/prisma/client';
import { pickFunTag } from './tags';
import { validateUsername } from './username';

export const usernameChangeDays = 30;
export const usernameHoldDays = 90;

const dayMs = 24 * 60 * 60 * 1000;

export const takenMessage = 'That username is taken.';

export type ClaimResult = { ok: true; username: string } | { ok: false; error: string };

export type ClaimClient = {
  $transaction<Result>(
    run: (transaction: Prisma.TransactionClient) => Promise<Result>
  ): Promise<Result>;
};

type ReadClient = Pick<Prisma.TransactionClient, 'makerProfile' | 'usernameHold'>;

export async function isUsernameTaken(
  client: ReadClient,
  userId: string,
  username: string,
  now = new Date(),
): Promise<boolean> {
  const owner = await client.makerProfile.findUnique({
    where: { username },
    select: { userId: true }
  });
  if (owner) return owner.userId !== userId;
  const hold = await client.usernameHold.findUnique({
    where: { username },
    select: { userId: true, releasedAt: true }
  });
  if (!hold || hold.userId === userId) return false;
  return now.getTime() - hold.releasedAt.getTime() < usernameHoldDays * dayMs;
}

export function nextChangeDate(changedAt: Date | null, now = new Date()): Date | null {
  if (!changedAt) return null;
  const next = new Date(changedAt.getTime() + usernameChangeDays * dayMs);
  return next > now ? next : null;
}

export async function claimUsername(
  client: ClaimClient,
  userId: string,
  input: string,
  now = new Date(),
  // only ever passed to hide the page: claiming never switches a hidden one back on
  isPublic?: false
): Promise<ClaimResult> {
  try {
    return await client.$transaction(async (transaction): Promise<ClaimResult> => {
      // maker first, then name: the same order everywhere, so claims cannot deadlock
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`maker:${userId}`}))`;
      const current = await transaction.makerProfile.findUnique({
        where: { userId },
        select: { username: true, usernameChangedAt: true }
      });
      const check = validateUsername(input, current?.username);
      if (!check.ok) return check;
      const { username } = check;
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`username:${username}`}))`;

      const hide = isPublic === false ? { isPublic } : {};
      if (current?.username === username) {
        if (isPublic === false) {
          await transaction.makerProfile.update({
            where: { userId },
            data: hide
          });
        }
        return { ok: true, username };
      }

      const next = current ? nextChangeDate(current.usernameChangedAt, now) : null;
      if (next) {
        const day = next.toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'long',
          timeZone: 'UTC'
        });
        return { ok: false, error: `You can change your username again on ${day}.` };
      }
      if (await isUsernameTaken(transaction, userId, username, now)) {
        return { ok: false, error: takenMessage };
      }

      await transaction.usernameHold.deleteMany({ where: { username } });
      if (!current) {
        await transaction.makerProfile.create({
          data: { userId, username, funTag: pickFunTag(), ...hide }
        });
        return { ok: true, username };
      }
      await transaction.usernameHold.upsert({
        where: { username: current.username },
        create: { username: current.username, userId, releasedAt: now },
        update: { userId, releasedAt: now }
      });
      await transaction.makerProfile.update({
        where: { userId },
        data: { username, usernameChangedAt: now, ...hide }
      });
      return { ok: true, username };
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') return { ok: false, error: takenMessage };
    throw error;
  }
}
