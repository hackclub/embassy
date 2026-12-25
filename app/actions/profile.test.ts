import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { reservedMessage } from '@/lib/profile/username';

let activeUser: { id: string } | null = { id: 'owner' };
mock.module('@/lib/active-user', () => ({ getActiveUser: async () => activeUser }));
const expired: string[] = [];
mock.module('next/cache', () => ({
  revalidatePath: () => {},
  revalidateTag: (tag: string) => expired.push(tag)
}));
mock.module('@/lib/rate-limit', () => ({
  RATE_LIMITS: { usernameCheck: {}, usernameClaim: {}, profileSwitch: {} },
  rateLimitIdentifier: async () => ({ allowed: true })
}));

const writes: unknown[] = [];
const record = async (args: unknown) => {
  writes.push(args);
};
let ownName: string | null = null;
const created: { isPublic?: boolean }[] = [];
const claimTransaction = {
  $executeRaw: async () => 0,
  makerProfile: {
    findUnique: async () => null,
    create: async ({ data }: { data: { isPublic?: boolean } }) => created.push(data)
  },
  usernameHold: { findUnique: async () => null, deleteMany: async () => {} }
};
mock.module('@/lib/prisma', () => ({
  prisma: {
    $transaction: async (run: (transaction: unknown) => unknown) => run(claimTransaction),
    project: {
      findFirst: async ({ where }: { where: { id: string; userId: string } }) =>
        where.id === 'mine' && where.userId === 'owner' ? { id: 'mine' } : null
    },
    profileHiddenProject: { upsert: record, deleteMany: record },
    makerProfile: {
      updateMany: record,
      findUnique: async ({ where }: { where: { userId?: string; username?: string } }) => {
        if (!ownName || (where.userId ?? 'owner') !== 'owner') return null;
        if (where.username !== undefined && where.username !== ownName) return null;
        return { userId: 'owner', username: ownName };
      }
    },
    usernameHold: { findUnique: async () => null }
  }
}));

const { checkUsernameAction, claimUsernameAction, setProfilePublicAction, setProjectHiddenAction } =
  await import('./profile');

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  activeUser = { id: 'owner' };
  ownName = null;
  writes.length = 0;
  expired.length = 0;
});

describe('profile actions', () => {
  it('does nothing for signed out or banned visitors', async () => {
    activeUser = null;
    await setProfilePublicAction(form({ isPublic: 'false' }));
    await setProjectHiddenAction(form({ projectId: 'mine', hidden: 'true' }));
    expect((await claimUsernameAction({}, form({ username: 'pixel' }))).error).toBeDefined();
    expect((await checkUsernameAction('pixel')).free).toBe(false);
    expect(writes).toHaveLength(0);
  });

  it('says a name that became reserved is fine for its owner only', async () => {
    ownName = 'admln';
    expect((await checkUsernameAction('Admln')).free).toBe(true);
    expect(await checkUsernameAction('adm1n')).toEqual({ free: false, message: reservedMessage });
    activeUser = { id: 'someone' };
    expect(await checkUsernameAction('admln')).toEqual({ free: false, message: reservedMessage });
  });

  it('only hides projects the caller owns', async () => {
    await setProjectHiddenAction(form({ projectId: 'theirs', hidden: 'true' }));
    expect(writes).toHaveLength(0);
    await setProjectHiddenAction(form({ projectId: 'mine', hidden: 'true' }));
    expect(writes).toHaveLength(1);
  });

  it('cannot turn a page back on that an admin hid', async () => {
    await setProfilePublicAction(form({ isPublic: 'true' }));
    await setProfilePublicAction(form({ isPublic: 'false' }));
    expect(writes).toEqual([
      { where: { userId: 'owner', hiddenByStaffAt: null }, data: { isPublic: true } },
      { where: { userId: 'owner' }, data: { isPublic: false } }
    ]);
  });

  it('stores a private claim as not public', async () => {
    created.length = 0;
    await claimUsernameAction({}, form({ username: 'pixel', visibility: 'private' }));
    await claimUsernameAction({}, form({ username: 'pixel', visibility: 'public' }));
    expect(created.map((data) => data.isPublic)).toEqual([false, undefined]);
  });

  it('expires the cached project list on every hide and show', async () => {
    await setProjectHiddenAction(form({ projectId: 'mine', hidden: 'true' }));
    await setProjectHiddenAction(form({ projectId: 'mine', hidden: 'false' }));
    expect(expired).toEqual(['explore', 'explore']);
  });

  it('switches the page off and back on, as the pop-up promises', async () => {
    await setProfilePublicAction(form({ isPublic: 'false' }));
    await setProfilePublicAction(form({ isPublic: 'true' }));
    expect(writes).toEqual([
      { where: { userId: 'owner' }, data: { isPublic: false } },
      { where: { userId: 'owner', hiddenByStaffAt: null }, data: { isPublic: true } }
    ]);
  });

  it('drops the leaderboard when a page changes its name or who can see it', async () => {
    await setProfilePublicAction(form({ isPublic: 'false' }));
    await claimUsernameAction({}, form({ username: 'pixel' }));
    expect(expired).toEqual(['leaderboard', 'leaderboard']);
  });

  it('only switches the caller’s own profile', async () => {
    await setProfilePublicAction(form({ isPublic: 'false', userId: 'victim' }));
    expect(writes).toEqual([{ where: { userId: 'owner' }, data: { isPublic: false } }]);
  });
});
