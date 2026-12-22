import { beforeEach, describe, expect, it, mock } from 'bun:test';

let actor: { id: string; role: string } | null = null;
const writes: string[] = [];
const audits: { action: string }[] = [];

mock.module('next/cache', () => ({ revalidatePath: () => {} }));
mock.module('next/navigation', () => ({
  redirect: () => {
    throw new Error('redirect');
  }
}));
mock.module('@/lib/audit', () => ({
  auditLog: async (entry: { action: string }) => {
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
      findUnique: async ({ where }: { where: { username: string } }) =>
        where.username === 'pixel' ? { userId: 'maker' } : null
    },
    profileTag: {
      create: async () => {
        writes.push('create');
        return { id: 'tag' };
      },
      findUnique: async () => ({ id: 'tag', name: 'Helper' })
    },
    profileTagAward: {
      create: async () => {
        writes.push('give');
      },
      deleteMany: async () => {
        writes.push('take');
        return { count: 1 };
      }
    }
  }
}));

const { createTagAction, giveTagAction, takeTagAction } = await import('./profileTags');

const actions = [createTagAction, giveTagAction, takeTagAction];

function form() {
  const data = new FormData();
  data.set('name', 'Helper');
  data.set('color', 'blue');
  data.set('tagId', 'tag');
  data.set('username', 'Pixel');
  return data;
}

beforeEach(() => {
  writes.length = 0;
  audits.length = 0;
});

describe('profile tag admin actions', () => {
  it('refuses signed out callers', async () => {
    actor = null;
    for (const action of actions) await expect(action({}, form())).rejects.toThrow('redirect');
    expect(writes).toHaveLength(0);
  });

  it('refuses everyone below admin', async () => {
    for (const role of ['PARTICIPANT', 'ORGANIZER']) {
      actor = { id: 'someone', role };
      for (const action of actions) expect((await action({}, form()))?.error).toBeDefined();
    }
    expect(writes).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('lets admins create, give and take, and logs each', async () => {
    actor = { id: 'boss', role: 'ADMIN' };
    for (const action of actions) expect((await action({}, form()))?.ok).toBeDefined();
    expect(writes).toEqual(['create', 'give', 'take']);
    expect(audits.map((entry) => entry.action)).toEqual([
      'PROFILE_TAG_CREATED',
      'PROFILE_TAG_GIVEN',
      'PROFILE_TAG_TAKEN'
    ]);
  });
});
