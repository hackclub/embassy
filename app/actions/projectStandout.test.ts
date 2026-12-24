import { beforeEach, describe, expect, it, mock } from 'bun:test';

let actor: { id: string; role: string } | null = null;
let changed = 1;
const updates: { where: Record<string, unknown>; data: Record<string, unknown> }[] = [];
const audits: { action: string; entityId: string }[] = [];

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
    project: {
      updateMany: async (query: (typeof updates)[number]) => {
        updates.push(query);
        return { count: changed };
      }
    }
  }
}));

const { setStandoutAction } = await import('./projectStandout');

function form(standout: boolean) {
  const data = new FormData();
  data.set('projectId', 'robot');
  data.set('standout', String(standout));
  return data;
}

beforeEach(() => {
  actor = { id: 'boss', role: 'ADMIN' };
  changed = 1;
  updates.length = 0;
  audits.length = 0;
});

describe('setStandoutAction', () => {
  it('refuses signed out callers and everyone below admin', async () => {
    actor = null;
    await expect(setStandoutAction({}, form(true))).rejects.toThrow('redirect');
    for (const role of ['PARTICIPANT', 'ORGANIZER']) {
      actor = { id: 'someone', role };
      expect((await setStandoutAction({}, form(true)))?.error).toBeDefined();
    }
    expect(updates).toHaveLength(0);
  });

  it('marks only an approved project and audits it', async () => {
    expect((await setStandoutAction({}, form(true)))?.ok).toBeDefined();
    expect(updates[0]?.where).toEqual({
      id: 'robot',
      standoutAt: null,
      deletedAt: null,
      submissions: { some: { status: 'ACCEPTED' } }
    });
    expect((await setStandoutAction({}, form(false)))?.ok).toBeDefined();
    expect(updates[1]?.data).toEqual({ standoutAt: null });
    expect(audits.map(({ action }) => action)).toEqual([
      'PROJECT_STANDOUT_SET',
      'PROJECT_STANDOUT_REMOVED'
    ]);
  });

  it('writes no audit entry when nothing changed', async () => {
    changed = 0;
    expect((await setStandoutAction({}, form(true)))?.error).toBeDefined();
    expect(audits).toHaveLength(0);
  });
});
