import { describe, expect, it, mock } from 'bun:test';

type Row = {
  bannedAt: Date | null;
  makerProfile: { userId: string } | null;
} | null;

let row: Row = null;
let broken = false;
mock.module('../prisma', () => ({
  prisma: {
    user: {
      findUnique: async () => {
        if (broken) throw new Error('database down');
        return row;
      }
    }
  }
}));

const { shouldAskForUsername } = await import('./claimGate');

describe('who sees the username pop-up', () => {
  it('asks a maker without a username', async () => {
    row = { bannedAt: null, makerProfile: null };
    expect(await shouldAskForUsername('maker')).toBe(true);
  });

  it('skips makers with a username, banned makers and unknown accounts', async () => {
    for (const next of [
      { bannedAt: null, makerProfile: { userId: 'maker' } },
      { bannedAt: new Date(), makerProfile: null },
      null
    ]) {
      row = next;
      expect(await shouldAskForUsername('maker')).toBe(false);
    }
  });

  it('shows nothing when the lookup fails', async () => {
    broken = true;
    expect(await shouldAskForUsername('maker')).toBe(false);
  });
});
