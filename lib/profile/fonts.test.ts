import { describe, expect, it } from 'bun:test';
import { fontFrom, fonts, isFont } from './fonts';

describe('profile fonts', () => {
  it('accepts only ids on the list', () => {
    for (const font of fonts) expect(isFont(font.id)).toBe(true);
    for (const value of ['Comic Sans', 'PIXEL', '', 'toString', null, undefined, 1, ['pixel']]) {
      expect(isFont(value)).toBe(false);
    }
  });

  it('falls back to the pixel font', () => {
    expect(fontFrom('serif')).toBe('serif');
    expect(fontFrom('"; font-family: x')).toBe('pixel');
    expect(fontFrom(null)).toBe('pixel');
  });
});
