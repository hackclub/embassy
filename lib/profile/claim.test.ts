import { beforeEach, describe, expect, it } from 'bun:test';
import {
  claimUsername,
  isUsernameTaken,
  takenMessage,
  type ClaimClient,
  type ClaimResult
} from './claim';
import { reservedMessage } from './username';

type Profile = {
  userId: string;
  username: string;
  usernameChangedAt: Date | null;
  isPublic?: boolean;
};
type Hold = { username: string; userId: string; releasedAt: Date };

let profiles: Profile[] = [];
let holds: Hold[] = [];

const duplicate = () => Object.assign(new Error('unique'), { code: 'P2002' });

const transaction = {
  $executeRaw: async () => 0,
  makerProfile: {
    findUnique: async ({ where }: { where: Partial<Profile> }) => {
      const row = profiles.find((profile) =>
        where.userId ? profile.userId === where.userId : profile.username === where.username
      );
      return row ? { ...row } : null;
    },
    // enforces the two unique indexes, as the database does
    create: async ({ data }: { data: { userId: string; username: string } }) => {
      if (profiles.some((row) => row.userId === data.userId || row.username === data.username)) {
        throw duplicate();
      }
      profiles.push({ ...data, usernameChangedAt: null });
    },
    update: async ({ where, data }: { where: { userId: string }; data: Partial<Profile> }) => {
      if (profiles.some((row) => row.username === data.username)) throw duplicate();
      Object.assign(profiles.find((row) => row.userId === where.userId)!, data);
    }
  },
  usernameHold: {
    findUnique: async ({ where }: { where: { username: string } }) =>
      holds.find((hold) => hold.username === where.username) ?? null,
    deleteMany: async ({ where }: { where: { username: string } }) => {
      holds = holds.filter((hold) => hold.username !== where.username);
    },
    upsert: async ({ create }: { create: Hold }) => {
      holds = holds.filter((hold) => hold.username !== create.username);
      holds.push(create);
    }
  }
};

const client = {
  $transaction: async (run: (tx: unknown) => unknown) => run(transaction)
} as unknown as ClaimClient;

const start = new Date('2026-01-01T00:00:00Z');
const days = (count: number) => new Date(start.getTime() + count * 24 * 60 * 60 * 1000);
const claim = (userId: string, name: string, day = 0) =>
  claimUsername(client, userId, name, days(day));

beforeEach(() => {
  profiles = [];
  holds = [];
});

describe('claimUsername', () => {
  it('treats names that differ only by case as the same', async () => {
    expect(await claim('one', 'Pixel')).toEqual({ ok: true, username: 'pixel' });
    expect(await claim('two', 'PIXEL')).toEqual({ ok: false, error: takenMessage });
  });

  it('gives one name to only one of two people claiming at once', async () => {
    const results = await Promise.all([claim('one', 'pixel'), claim('two', 'pixel')]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, error: takenMessage }]);
    expect(profiles).toHaveLength(1);
  });

  it('allows the first change at once, then one per 30 days', async () => {
    await claim('one', 'first');
    expect((await claim('one', 'second')).ok).toBe(true);
    expect((await claim('one', 'third', 29)).ok).toBe(false);
    expect((await claim('one', 'third', 31)).ok).toBe(true);
  });

  it('holds a released name for 90 days for everyone but its previous owner', async () => {
    await claim('one', 'first');
    await claim('one', 'second');
    expect(await claim('two', 'first', 89)).toEqual({ ok: false, error: takenMessage });
    expect(await isUsernameTaken(transaction as never, 'two', 'first', days(89))).toBe(true);
    expect(await isUsernameTaken(transaction as never, 'one', 'first', days(89))).toBe(false);
    expect((await claim('two', 'first', 91)).ok).toBe(true);
    expect(holds).toHaveLength(0);
  });

  it('lets the previous owner take a held name back', async () => {
    await claim('one', 'first');
    await claim('one', 'second');
    expect((await claim('one', 'first', 31)).ok).toBe(true);
    expect(holds.map((hold) => hold.username)).toEqual(['second']);
  });

  it('stores a private claim as not public', async () => {
    await claimUsername(client, 'one', 'quiet', start, false);
    await claim('two', 'loud');
    expect(profiles.map((profile) => profile.isPublic)).toEqual([false, undefined]);
    await claimUsername(client, 'two', 'loud', start, false);
    expect(profiles[1]?.isPublic).toBe(false);
  });

  describe('someone whose name became reserved', () => {
    const refused: ClaimResult = { ok: false, error: reservedMessage };
    beforeEach(() => {
      profiles = [{ userId: 'one', username: 'admln', usernameChangedAt: null, isPublic: true }];
    });

    it('can save it unchanged', async () => {
      expect(await claim('one', ' Admln ')).toEqual({ ok: true, username: 'admln' });
      expect(profiles).toEqual([
        { userId: 'one', username: 'admln', usernameChangedAt: null, isPublic: true }
      ]);
    });

    it('can still hide the page', async () => {
      const result = await claimUsername(client, 'one', 'admln', start, false);
      expect(result).toEqual({ ok: true, username: 'admln' });
      expect(profiles[0]?.isPublic).toBe(false);
    });

    it('cannot change to another reserved name', async () => {
      expect(await claim('one', 'adm1n')).toEqual(refused);
      expect(await claim('one', 'adm-ln')).toEqual(refused);
      expect(profiles[0]?.username).toBe('admln');
    });

    it('cannot take it back after giving it up', async () => {
      expect((await claim('one', 'pixel')).ok).toBe(true);
      expect(await claim('one', 'admln', 31)).toEqual(refused);
    });

    it('is the only one who gets the exception', async () => {
      expect(await claim('two', 'admln')).toEqual(refused);
      expect(profiles).toHaveLength(1);
    });
  });

  it('never writes an invalid name', async () => {
    expect((await claim('one', 'admin')).ok).toBe(false);
    expect(profiles).toHaveLength(0);
  });
});
