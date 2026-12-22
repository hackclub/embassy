import { beforeEach, describe, expect, it, mock } from 'bun:test';

let viewer: { id: string } | null = null;
let count = 1;
const writes: { where: unknown; data: Record<string, unknown> }[] = [];

mock.module('next/cache', () => ({
  revalidatePath: () => {},
  revalidateTag: () => {},
  unstable_cache: <Value>(run: Value) => run
}));
mock.module('@/lib/active-user', () => ({ getActiveUser: async () => viewer }));
mock.module('@/lib/rate-limit', () => ({
  RATE_LIMITS: { profileSave: {} },
  rateLimitIdentifier: async () => ({ allowed: true })
}));
const database = {
  prisma: {
    project: { findMany: async () => [{ id: 'mine' }] },
    makerProfile: {
      findUnique: async () => null,
      updateMany: async (args: (typeof writes)[number]) => {
        writes.push(args);
        return { count };
      }
    }
  }
};
mock.module('@/lib/prisma', () => database);
mock.module('../prisma', () => database);

const { saveProfileAction } = await import('./profileCustomise');

const input = {
  bio: 'hi',
  links: ['https://example.com'],
  theme: { accent: 'blue', banner: 'stars', font: 'serif' },
  stickers: [],
  userId: 'victim'
};

beforeEach(() => {
  viewer = { id: 'owner' };
  count = 1;
  writes.length = 0;
});

describe('saveProfileAction', () => {
  it('refuses signed out and banned callers', async () => {
    viewer = null;
    expect((await saveProfileAction(input)).error).toBeDefined();
    expect(writes).toHaveLength(0);
  });

  it('only ever writes the caller’s own profile', async () => {
    expect((await saveProfileAction(input)).ok).toBeDefined();
    expect(writes).toHaveLength(1);
    expect(writes[0]!.where).toEqual({ userId: 'owner' });
    expect(Object.keys(writes[0]!.data).sort()).toEqual([
      'accent',
      'banner',
      'bio',
      'font',
      'links',
      'stickers'
    ]);
  });

  it('refuses a banner that is not on the list', async () => {
    const unknown = { ...input, theme: { ...input.theme, banner: 'secret' } };
    expect((await saveProfileAction(unknown)).error).toBeDefined();
    expect(writes).toHaveLength(0);
  });

  it('writes nothing when any part is refused', async () => {
    for (const bad of [
      { ...input, theme: { ...input.theme, font: 'nope' } },
      { ...input, theme: { ...input.theme, banner: 'nope' } },
      { ...input, stickers: [{ sticker: 'nope' }] }
    ]) {
      expect((await saveProfileAction(bad)).error).toBeDefined();
    }
    expect(writes).toHaveLength(0);
  });

  it('says so when there is no profile', async () => {
    count = 0;
    expect((await saveProfileAction(input)).error).toBeDefined();
  });
});
