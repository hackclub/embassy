import { beforeEach, describe, expect, it, mock } from 'bun:test';

let actor: { id: string; role: string } | null = null;
const writes: string[] = [];
const audits: string[] = [];

const expired: string[] = [];
mock.module('next/cache', () => ({
  revalidatePath: () => {},
  revalidateTag: (tag: string) => expired.push(tag)
}));
mock.module('next/navigation', () => ({
  redirect: () => {
    throw new Error('redirect');
  }
}));
mock.module('@/lib/audit', () => ({
  auditLog: async (entry: { action: string }) => audits.push(entry.action)
}));
mock.module('@/lib/org', () => ({
  getCurrentUserWithRole: async () => actor,
  hasRole: (held: string) => held === 'ADMIN'
}));
const record = (kind: string) => async () => {
  writes.push(kind);
  return { count: 1 };
};
mock.module('@/lib/prisma', () => ({
  prisma: {
    profileComment: { updateMany: record('remove') },
    profileCommentReport: { updateMany: record('resolve') },
    makerProfile: {
      findUnique: async () => ({ userId: 'maker', bio: 'old', links: [] }),
      update: record('clear')
    }
  }
}));

const {
  removeReportedCommentAction,
  dismissReportsAction,
  clearProfileTextAction,
  setPageHiddenAction
} = await import('./profileReports');

const actions = [
  removeReportedCommentAction,
  dismissReportsAction,
  clearProfileTextAction,
  setPageHiddenAction
];

function form() {
  const data = new FormData();
  data.set('commentId', 'c1');
  data.set('username', 'Pixel');
  data.set('hide', 'true');
  return data;
}

beforeEach(() => {
  writes.length = 0;
  audits.length = 0;
  expired.length = 0;
});

describe('profile report admin actions', () => {
  it('refuses signed out callers and everyone below admin', async () => {
    actor = null;
    for (const action of actions) await expect(action({}, form())).rejects.toThrow('redirect');
    for (const role of ['PARTICIPANT', 'ORGANIZER']) {
      actor = { id: 'someone', role };
      for (const action of actions) expect((await action({}, form()))?.error).toBeDefined();
    }
    expect(writes).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it('takes a hidden page off the leaderboard at once', async () => {
    actor = { id: 'boss', role: 'ADMIN' };
    await setPageHiddenAction({}, form());
    expect(expired).toEqual(['leaderboard']);
  });

  it('logs every removal, dismissal and clear', async () => {
    actor = { id: 'boss', role: 'ADMIN' };
    for (const action of actions) expect((await action({}, form()))?.ok).toBeDefined();
    expect(writes).toEqual(['remove', 'resolve', 'resolve', 'clear', 'clear']);
    expect(audits).toEqual([
      'PROFILE_COMMENT_REMOVED',
      'PROFILE_REPORTS_DISMISSED',
      'PROFILE_TEXT_CLEARED',
      'PROFILE_PAGE_HIDDEN'
    ]);
  });
});
