import { beforeEach, describe, expect, it, mock } from 'bun:test';

let actor: { id: string; role: string } | null = null;
let stored = new Map<string, { imageUrl: string; credit: string | null }>();
let uploads = 0;
const audits: { action: string }[] = [];

mock.module('next/cache', () => ({ revalidatePath: () => {}, unstable_cache: <T>(run: T) => run }));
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
mock.module('@/lib/r2', () => ({
  isR2Enabled: () => true,
  storeImageUpload: async ({ body }: { body: Buffer }) => {
    if (body.toString() !== 'picture') throw new Error('INVALID_IMAGE');
    uploads += 1;
    return 'https://images.example.test/shop/boss/new.webp';
  }
}));
mock.module('@/lib/prisma', () => ({
  prisma: {
    profileBadgePicture: {
      upsert: async ({
        where,
        create
      }: {
        where: { badge: string };
        create: { imageUrl: string; credit: string | null };
      }) => {
        stored.set(where.badge, create);
      },
      updateMany: async ({ where }: { where: { badge: string } }) => ({
        count: Number(stored.has(where.badge))
      }),
      deleteMany: async ({ where }: { where: { badge: string } }) => ({
        count: Number(stored.delete(where.badge))
      })
    }
  }
}));

const { saveBadgePictureAction, removeBadgePictureAction } = await import('./profileBadgePictures');

function form(fields: { badge?: string; credit?: string; file?: File }) {
  const data = new FormData();
  data.set('badge', fields.badge ?? 'envoy');
  if (fields.credit) data.set('credit', fields.credit);
  if (fields.file) data.set('picture', fields.file);
  return data;
}

const picture = () => new File(['picture'], 'badge.png', { type: 'image/png' });

beforeEach(() => {
  actor = { id: 'boss', role: 'ADMIN' };
  stored = new Map();
  uploads = 0;
  audits.length = 0;
});

describe('badge picture actions', () => {
  it('refuses signed out callers and everyone below admin', async () => {
    for (const action of [saveBadgePictureAction, removeBadgePictureAction]) {
      actor = null;
      await expect(action({}, form({ file: picture() }))).rejects.toThrow('redirect');
      actor = { id: 'someone', role: 'ORGANIZER' };
      expect((await action({}, form({ file: picture() })))?.error).toBeDefined();
    }
    expect(uploads).toBe(0);
    expect(audits).toHaveLength(0);
  });

  it('refuses what is not an image or is too big', async () => {
    const files = [
      new File(['picture'], 'badge.txt', { type: 'text/plain' }),
      new File(['not really'], 'badge.png', { type: 'image/png' }),
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'badge.png', { type: 'image/png' })
    ];
    for (const file of files) {
      expect((await saveBadgePictureAction({}, form({ file })))?.error).toBeDefined();
    }
    expect(stored.size).toBe(0);
  });

  it('checks the credit before uploading', async () => {
    const result = await saveBadgePictureAction(
      {},
      form({ file: picture(), credit: 'me@example.com' })
    );
    expect(result?.error).toBeDefined();
    expect(uploads).toBe(0);
  });

  it('saves and removes a picture, auditing both', async () => {
    await saveBadgePictureAction({}, form({ file: picture(), credit: 'otter' }));
    expect(stored.get('envoy')).toMatchObject({ credit: 'otter' });
    await removeBadgePictureAction({}, form({}));
    expect(stored.size).toBe(0);
    expect(audits.map((entry) => entry.action)).toEqual([
      'PROFILE_BADGE_PICTURE_SET',
      'PROFILE_BADGE_PICTURE_REMOVED'
    ]);
  });
});
