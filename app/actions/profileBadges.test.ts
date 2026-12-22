import { beforeEach, describe, expect, it, mock } from 'bun:test';

let actor: { id: string; role: string } | null = null;
let held = new Set<string>();
const audits: { action: string; entityId: string; afterValue: unknown }[] = [];
const makers = [
  { userId: 'one', username: 'pixel' },
  { userId: 'two', username: 'otter' }
];

mock.module('next/cache', () => ({ revalidatePath: () => {} }));
mock.module('next/navigation', () => ({
  redirect: () => {
    throw new Error('redirect');
  }
}));
mock.module('@/lib/audit', () => ({
  auditLog: async (entry: (typeof audits)[number]) => {
    audits.push(entry);
  }
}));
mock.module('@/lib/org', () => ({
  getCurrentUserWithRole: async () => actor,
  hasRole: (role: string, minimum: string) => minimum === 'ADMIN' && /ADMIN/.test(role)
}));
mock.module('@/lib/prisma', () => ({
  prisma: {
    makerProfile: {
      findMany: async ({ where }: { where: { username: { in: string[] } } }) =>
        makers.filter((maker) => where.username.in.includes(maker.username))
    },
    profileBadgeAward: {
      createManyAndReturn: async ({ data }: { data: { userId: string; badge: string }[] }) => {
        const fresh = data.filter((row) => !held.has(`${row.userId} ${row.badge}`));
        for (const row of fresh) held.add(`${row.userId} ${row.badge}`);
        return fresh.map(({ userId }) => ({ userId }));
      },
      deleteMany: async ({ where }: { where: { userId: string; badge: string } }) => ({
        count: Number(held.delete(`${where.userId} ${where.badge}`))
      })
    }
  }
}));

const { giveBadgeAction, takeBadgeAction } = await import('./profileBadges');

function form(badge: string, ...usernames: string[]) {
  const data = new FormData();
  data.set('badge', badge);
  for (const username of usernames) data.append('username', username);
  return data;
}

beforeEach(() => {
  actor = { id: 'boss', role: 'ADMIN' };
  held = new Set();
  audits.length = 0;
});

describe('badge admin actions', () => {
  it('refuses signed out callers and everyone below admin', async () => {
    for (const action of [giveBadgeAction, takeBadgeAction]) {
      actor = null;
      await expect(action({}, form('flake', 'pixel'))).rejects.toThrow('redirect');
      for (const role of ['PARTICIPANT', 'ORGANIZER']) {
        actor = { id: 'someone', role };
        expect((await action({}, form('flake', 'pixel')))?.error).toBeDefined();
      }
    }
    expect(held.size).toBe(0);
    expect(audits).toHaveLength(0);
  });

  it('gives one badge to several makers and audits each', async () => {
    const result = await giveBadgeAction({}, form('envoy', 'Pixel', 'otter', 'pixel'));
    expect(result?.ok).toBeDefined();
    expect([...held].sort()).toEqual(['one envoy', 'two envoy']);
    expect(audits.map((entry) => entry.action)).toEqual([
      'PROFILE_BADGE_GIVEN',
      'PROFILE_BADGE_GIVEN'
    ]);
  });

  it('only audits what actually changed', async () => {
    held.add('one envoy');
    await giveBadgeAction({}, form('envoy', 'pixel', 'otter'));
    expect(audits.map((entry) => entry.afterValue)).toEqual([makers[1]]);
    expect((await giveBadgeAction({}, form('envoy', 'pixel')))?.error).toBeDefined();
    expect(audits).toHaveLength(1);
  });

  it('refuses badges that are not on the list', async () => {
    expect((await giveBadgeAction({}, form('king', 'pixel')))?.error).toBeDefined();
    expect((await takeBadgeAction({}, form('king', 'pixel')))?.error).toBeDefined();
    expect(held.size).toBe(0);
  });

  it('takes a badge back once', async () => {
    held.add('one consul');
    expect((await takeBadgeAction({}, form('consul', 'pixel')))?.ok).toBeDefined();
    expect((await takeBadgeAction({}, form('consul', 'pixel')))?.error).toBeDefined();
    expect(audits.map((entry) => entry.action)).toEqual(['PROFILE_BADGE_TAKEN']);
  });
});
