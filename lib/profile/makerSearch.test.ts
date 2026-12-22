import { describe, expect, it, mock } from 'bun:test';

const makers = [
  { username: 'pixel', user: { slackId: 'U1' } },
  { username: 'otter', user: { slackId: 'U2' } }
];
const selects: unknown[] = [];

const prisma = {
  makerProfile: {
    findMany: async ({ where, select }: { where?: unknown; select: unknown }) => {
      selects.push(select);
      return where ? makers.filter((maker) => JSON.stringify(where).includes(maker.username)) : makers;
    }
  }
};
mock.module('../prisma', () => ({ prisma }));
mock.module('@/lib/prisma', () => ({ prisma }));
mock.module('../viewerNames', () => ({
  slackNamesFor: async () => new Map([['U2', 'Zed Slack']])
}));

const { searchMakers } = await import('./makerSearch');

describe('searchMakers', () => {
  it('finds by username or slack name and returns no ids', async () => {
    expect(await searchMakers('pixel, zed')).toEqual([
      { username: 'pixel', slackName: null },
      { username: 'otter', slackName: 'Zed Slack' }
    ]);
  });

  it('never selects real names', async () => {
    await searchMakers('zed');
    for (const select of selects) {
      expect(select).toEqual({ username: true, user: { select: { slackId: true } } });
    }
  });

  it('asks for nothing on an empty search', async () => {
    selects.length = 0;
    expect(await searchMakers(' a ,')).toEqual([]);
    expect(selects).toHaveLength(0);
  });
});
