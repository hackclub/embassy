import { beforeEach, describe, expect, it, mock } from 'bun:test';

let role = 'ADMIN';
const writes: unknown[] = [];
const audits: { action: string }[] = [];
mock.module('next/cache', () => ({
  revalidatePath: () => {},
  unstable_cache: (run: unknown) => run
}));
mock.module('@/lib/profile/badgeAdmin', () => ({
  badgeAdmin: async () => (role === 'ADMIN' ? { id: 'admin' } : null)
}));
mock.module('@/lib/audit', () => ({
  auditLog: async (entry: { action: string }) => {
    audits.push(entry);
  }
}));
mock.module('@/lib/prisma', () => ({
  prisma: {
    profileEmojiBlock: {
      upsert: async (args: unknown) => writes.push(args),
      deleteMany: async (args: unknown) => ({ count: writes.push(args) && 1 })
    }
  }
}));

const { blockEmojiAction, unblockEmojiAction } = await import('./profileEmojiBlock');

const form = (name: string) => {
  const data = new FormData();
  data.set('name', name);
  return data;
};

beforeEach(() => {
  role = 'ADMIN';
  writes.length = 0;
  audits.length = 0;
});

describe('emoji blocklist actions', () => {
  it('is for admins only', async () => {
    role = 'REVIEWER';
    expect((await blockEmojiAction(undefined, form('yay')))?.error).toBeDefined();
    expect((await unblockEmojiAction(undefined, form('yay')))?.error).toBeDefined();
    expect(writes).toHaveLength(0);
  });

  it('blocks and unblocks by name, with an audit entry each', async () => {
    expect((await blockEmojiAction(undefined, form(' :Yay: ')))?.ok).toBe('Blocked :yay:.');
    expect((await blockEmojiAction(undefined, form('not a name')))?.error).toBeDefined();
    expect((await unblockEmojiAction(undefined, form('yay')))?.ok).toBeDefined();
    expect(audits.map(({ action }) => action)).toEqual([
      'PROFILE_EMOJI_BLOCKED',
      'PROFILE_EMOJI_UNBLOCKED'
    ]);
  });
});
