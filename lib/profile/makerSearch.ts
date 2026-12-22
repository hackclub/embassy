import { prisma } from '../prisma';
import { slackNamesFor } from '../viewerNames';

export type FoundMaker = { username: string; slackName: string | null };

const scanLimit = 1000;
const resultLimit = 30;
const lookupBatch = 50;

// by username or slack name, several split by commas. real names are never read here
export async function searchMakers(query: string): Promise<FoundMaker[]> {
  const terms = query
    .split(',')
    .map((term) => term.trim().replace(/^@/, '').toLowerCase())
    .filter((term) => term.length >= 2)
    .slice(0, 20);
  if (terms.length === 0) return [];
  const matches = (value: string) => terms.some((term) => value.toLowerCase().includes(term));
  const select = { username: true, user: { select: { slackId: true } } } as const;
  const [byUsername, recent] = await Promise.all([
    prisma.makerProfile.findMany({
      where: { OR: terms.map((term) => ({ username: { contains: term } })) },
      orderBy: { username: 'asc' },
      take: resultLimit,
      select
    }),
    prisma.makerProfile.findMany({ orderBy: { updatedAt: 'desc' }, take: scanLimit, select })
  ]);
  const slackIds = [...byUsername, ...recent].map((row) => row.user.slackId);
  const names = new Map<string, string>();
  for (let start = 0; start < slackIds.length; start += lookupBatch) {
    const batch = await slackNamesFor(slackIds.slice(start, start + lookupBatch));
    batch.forEach((name, slackId) => names.set(slackId, name));
  }
  const found = new Map<string, FoundMaker>();
  for (const { username, user } of [...byUsername, ...recent]) {
    const slackName = (user.slackId && names.get(user.slackId)) || null;
    if (matches(username) || (slackName && matches(slackName))) {
      found.set(username, { username, slackName });
    }
  }
  return [...found.values()].slice(0, resultLimit);
}
