import { beforeEach, describe, expect, it, mock } from 'bun:test';

let viewer: { id: string } | null = null;
let maker: { userId: string; username: string; isPrivate: boolean } | null = null;
let allowed = true;
const writes: { kind: string; args: unknown }[] = [];
const counted: unknown[] = [];

mock.module('next/cache', () => ({ revalidatePath: () => {} }));
mock.module('@/lib/active-user', () => ({ getActiveUser: async () => viewer }));
mock.module('@/lib/rate-limit', () => ({
  RATE_LIMITS: { profileSocial: {} },
  rateLimitIdentifier: async () => ({ allowed })
}));
mock.module('@/lib/profile/publicProfile', () => ({ findVisibleMaker: async () => maker }));
// the button is a client component, only what it is handed matters here
mock.module('../u/[username]/SocialButtons', () => ({ default: () => null }));
const record = (kind: string) => async (args: unknown) => {
  writes.push({ kind, args });
  return { count: 1 };
};
const database = {
  prisma: {
    makerFollow: {
      count: async (args: { where: Record<string, unknown> }) => {
        counted.push(args.where);
        return 'followerId' in args.where ? 1 : 3;
      },
      createMany: record('add'),
      deleteMany: record('remove')
    }
  }
};
mock.module('@/lib/prisma', () => database);
mock.module('../prisma', () => database);

const { setFollowAction } = await import('./profileSocial');
const { profileSocial } = await import('../u/[username]/profileSocial');

beforeEach(() => {
  viewer = { id: 'visitor' };
  maker = { userId: 'owner', username: 'pixel', isPrivate: false };
  allowed = true;
  writes.length = 0;
  counted.length = 0;
});

const refused = async () => {
  for (const wanted of [true, false]) {
    expect((await setFollowAction('pixel', wanted)).error).toBeDefined();
  }
  expect(writes).toHaveLength(0);
};

describe('follows', () => {
  it('refuses signed out and banned callers', async () => {
    viewer = null;
    await refused();
  });

  it('refuses your own page', async () => {
    viewer = { id: 'owner' };
    await refused();
  });

  it('refuses private, banned and unknown pages', async () => {
    maker!.isPrivate = true;
    await refused();
    maker = null;
    await refused();
  });

  it('is rate limited', async () => {
    allowed = false;
    await refused();
  });

  it('adds once however often it is asked, and only as the signed in viewer', async () => {
    await setFollowAction('pixel', true);
    await setFollowAction('pixel', false);
    expect(writes).toEqual([
      {
        kind: 'add',
        args: { data: [{ followerId: 'visitor', followedId: 'owner' }], skipDuplicates: true }
      },
      { kind: 'remove', args: { where: { followerId: 'visitor', followedId: 'owner' } } }
    ]);
  });
});

describe('what the page is handed', () => {
  it('gives signed out visitors a number and nothing else, without banned people', async () => {
    viewer = null;
    expect((await profileSocial('pixel'))!.props).toEqual({
      username: 'pixel',
      followers: 3,
      viewer: 'signedOut'
    });
    expect(counted).toEqual([
      { followedId: 'owner', follower: { bannedAt: null } }
    ]);
  });

  it('adds only the viewer’s own state, never who else', async () => {
    expect((await profileSocial('pixel'))!.props.viewer).toEqual({ followed: true });
    viewer = { id: 'owner' };
    expect((await profileSocial('pixel'))!.props.viewer).toBe('own');
  });

  it('shows nothing on private or missing pages', async () => {
    viewer = { id: 'owner' };
    maker!.isPrivate = true;
    expect(await profileSocial('pixel')).toBeNull();
    maker = null;
    expect(await profileSocial('pixel')).toBeNull();
    expect(counted).toHaveLength(0);
  });
});
