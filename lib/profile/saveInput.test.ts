import { describe, expect, it } from 'bun:test';
import { checkProfileInput } from './saveInput';

const input = {
  bio: 'hi',
  links: [],
  theme: { accent: 'blue', banner: 'stars', font: 'serif' },
  stickers: [{ sticker: 'heidi', x: 5, y: 5, rotate: 0, scale: 1 }]
};

describe('checkProfileInput', () => {
  it('takes a whole save', () => {
    expect(checkProfileInput(input, 0).ok).toBe(true);
  });

  it('refuses a bad part', () => {
    for (const bad of [
      null,
      { ...input, bio: 'a@example.com' },
      { ...input, links: ['javascript:alert(1)'] },
      { ...input, theme: { ...input.theme, accent: 'plaid' } },
      { ...input, theme: { ...input.theme, font: 'comic' } },
      { ...input, stickers: [{ ...input.stickers[0], sticker: 'passport' }] }
    ]) {
      expect(checkProfileInput(bad, 0).ok).toBe(false);
    }
  });
});
