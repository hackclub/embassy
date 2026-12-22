import { beforeEach, describe, expect, it, mock } from 'bun:test';

let viewer: { id: string } | null = null;
let role = 'PARTICIPANT';
let allowed = true;
let enabled = true;
let isPrivate = false;
let comment: { id: string; authorId: string; profileUserId: string } | null = null;
const reads: string[] = [];
const writes: { kind: string; args: unknown }[] = [];
const audits: string[] = [];
const listed: unknown[] = [];
let authorPage: { username: string; isPublic: boolean } | null = null;

mock.module('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
mock.module('@/lib/active-user', () => ({ getActiveUser: async () => viewer }));
mock.module('@/lib/org', () => ({
  getCurrentUserWithRole: async () => viewer && { ...viewer, role },
  hasRole: (held: string) => held === 'ADMIN'
}));
mock.module('@/lib/audit', () => ({
  auditLog: async (entry: { action: string }) => audits.push(entry.action)
}));
mock.module('@/lib/rate-limit', () => ({
  RATE_LIMITS: { profileComment: {}, profileReport: {} },
  rateLimitIdentifier: async () => ({ allowed })
}));
mock.module('@/lib/profile/publicProfile', () => ({
  findVisibleMaker: async (username: string) => {
    reads.push('maker');
    return username === 'pixel' ? { userId: 'owner', username, isPrivate } : null;
  }
}));
mock.module('@/app/(site)/me/explore/slackAuthors', () => ({
  slackNamesFor: async () => new Map(),
  authorName: () => 'a maker'
}));
// the panel is a client component, only whether it gets rendered matters here
mock.module('../u/[username]/CommentsPanel', () => ({ default: () => null }));
const record = (kind: string) => async (args: unknown) => {
  writes.push({ kind, args });
  return { count: 1 };
};
const database = {
  prisma: {
    makerProfile: {
      findUnique: async () => {
        reads.push('profile');
        return { commentsEnabled: enabled };
      },
      updateMany: record('toggle')
    },
    profileComment: {
      findFirst: async () => comment,
      findMany: async (args: unknown) => {
        listed.push(args);
        return [
          {
            id: 'c1',
            authorId: 'author',
            body: 'nice',
            createdAt: new Date('2026-12-20T10:00:00Z'),
            author: { slackId: null, makerProfile: authorPage }
          }
        ];
      },
      create: record('comment'),
      updateMany: record('delete')
    },
    profileCommentReport: { create: record('report') }
  }
};
mock.module('@/lib/prisma', () => database);
mock.module('../prisma', () => database);

const { postCommentAction, deleteCommentAction, reportCommentAction, setCommentsEnabledAction } =
  await import('./profileComments');
const { commentsButton } = await import('../u/[username]/commentsButton');
const { loadComments } = await import('@/lib/profile/comments');

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const post = (body: string) => postCommentAction({}, form({ username: 'pixel', body }));
const remove = () => deleteCommentAction({}, form({ commentId: 'c1' }));
const report = () => reportCommentAction({}, form({ commentId: 'c1' }));

beforeEach(() => {
  viewer = { id: 'visitor' };
  role = 'PARTICIPANT';
  allowed = true;
  enabled = true;
  isPrivate = false;
  comment = { id: 'c1', authorId: 'author', profileUserId: 'owner' };
  reads.length = 0;
  writes.length = 0;
  audits.length = 0;
  listed.length = 0;
  authorPage = null;
});

describe('comments on the page', () => {
  it('gives signed out and banned visitors nothing and reads nothing', async () => {
    viewer = null;
    expect(await commentsButton('pixel')).toBeNull();
    expect(reads).toHaveLength(0);
    expect(listed).toHaveLength(0);
  });

  it('shows nothing on unknown, switched off or comment free pages', async () => {
    expect(await commentsButton('nobody')).toBeNull();
    isPrivate = true;
    expect(await commentsButton('pixel')).toBeNull();
    isPrivate = false;
    enabled = false;
    expect(await commentsButton('pixel')).toBeNull();
    expect(listed).toHaveLength(0);
  });

  it('lists live comments of unbanned authors, newest first and bounded', async () => {
    const node = await commentsButton('pixel');
    expect(node!.props.comments).toEqual([
      { id: 'c1', author: 'a maker', body: 'nice', date: '20 Dec', own: false, canDelete: false }
    ]);
    expect(listed[0]).toMatchObject({
      where: { profileUserId: 'owner', deletedAt: null, author: { bannedAt: null } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50
    });
  });
});

describe('profile comment actions', () => {
  it('refuses every write from signed out or banned visitors', async () => {
    viewer = null;
    expect((await post('hi')).error).toBeDefined();
    expect((await remove()).error).toBeDefined();
    expect((await report()).error).toBeDefined();
    await setCommentsEnabledAction(form({ commentsEnabled: 'false' }));
    expect(writes).toHaveLength(0);
  });

  it('posts cleaned text as the signed in viewer', async () => {
    expect((await post('  nice\n\u202ework  ')).ok).toBeDefined();
    expect(writes).toEqual([
      {
        kind: 'comment',
        args: { data: { profileUserId: 'owner', authorId: 'visitor', body: 'nice work' } }
      }
    ]);
  });

  it('refuses long, rude, contact, link, empty, rate limited and hidden comments', async () => {
    const bad = ['a'.repeat(281), 'shit', 'a@example.com', '07700 900123', 'example.com', '   '];
    for (const body of bad) expect((await post(body)).error).toBeDefined();
    allowed = false;
    expect((await post('hi')).error).toBeDefined();
    allowed = true;
    enabled = false;
    expect((await post('hi')).error).toBeDefined();
    enabled = true;
    isPrivate = true;
    expect((await post('hi')).error).toBeDefined();
    expect(writes).toHaveLength(0);
  });

  it('shows an author’s username only while their page is public', async () => {
    for (const [isPublic, author] of [
      [true, 'moth'],
      [false, 'a maker']
    ] as const) {
      authorPage = { username: 'moth', isPublic };
      const [shown] = await loadComments('owner', { id: 'visitor', isAdmin: false });
      expect(shown!.author).toBe(author);
    }
  });

  it('lets only the author, the page owner or an admin delete', async () => {
    expect((await remove()).error).toBeDefined();
    expect(writes).toHaveLength(0);
    for (const id of ['author', 'owner']) {
      viewer = { id };
      expect((await remove()).ok).toBeDefined();
    }
    expect(audits).toHaveLength(0);
    viewer = { id: 'boss' };
    role = 'ADMIN';
    expect((await remove()).ok).toBeDefined();
    expect(audits).toEqual(['PROFILE_COMMENT_REMOVED']);
  });

  it('takes limited reports of other people’s comments only', async () => {
    viewer = { id: 'author' };
    expect((await report()).error).toBeDefined();
    viewer = { id: 'visitor' };
    allowed = false;
    expect((await report()).error).toBeDefined();
    allowed = true;
    expect((await report()).ok).toBeDefined();
    expect(writes).toEqual([
      { kind: 'report', args: { data: { commentId: 'c1', reporterId: 'visitor' } } }
    ]);
  });

  it('switches only the caller’s own comments off', async () => {
    await setCommentsEnabledAction(form({ commentsEnabled: 'false', userId: 'victim' }));
    expect(writes).toEqual([
      { kind: 'toggle', args: { where: { userId: 'visitor' }, data: { commentsEnabled: false } } }
    ]);
  });
});
