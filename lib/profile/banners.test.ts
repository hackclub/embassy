import { describe, expect, it } from 'bun:test';
import { bannerPatterns, seedFrom } from './bannerPatterns';
import { bannerFrom, banners, isBanner } from './banners';

describe('banners', () => {
  it('lets any maker pick the listed banners and nothing else', () => {
    for (const banner of banners) expect(isBanner(banner)).toBe(true);
    expect(isBanner('secret')).toBe(false);
    expect(isBanner('toString')).toBe(false);
    expect(bannerFrom('secret')).toBe('sunset');
  });

  it('falls back to sunset for a stored banner that is gone', () => {
    for (const gone of ['plasma', 'rain', 'moire']) expect(bannerFrom(gone)).toBe('sunset');
  });

  it('fills every pixel with a number, the same way for the same seed', () => {
    for (const banner of banners) {
      const draw = () => {
        const values = new Float32Array(48 * 20).fill(Number.NaN);
        bannerPatterns[banner]({ width: 48, height: 20, seed: seedFrom('pixel') }, values);
        return values;
      };
      const first = draw();
      expect(first.every(Number.isFinite)).toBe(true);
      expect(draw()).toEqual(first);
    }
  });
});
