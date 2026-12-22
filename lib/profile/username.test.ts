import { describe, expect, it } from 'bun:test';
import { containsOffensiveWord } from '../wordCheck';
import { validateUsername } from './username';

describe('validateUsername', () => {
  it('lowercases and trims', () => {
    expect(validateUsername('  Pixel_Cat-9 ')).toEqual({ ok: true, username: 'pixel_cat-9' });
  });

  it('enforces length', () => {
    expect(validateUsername('ab').ok).toBe(false);
    expect(validateUsername('abc').ok).toBe(true);
    expect(validateUsername('a'.repeat(20)).ok).toBe(true);
    expect(validateUsername('a'.repeat(21)).ok).toBe(false);
  });

  it('allows only single separators between alphanumerics', () => {
    for (const bad of ['_abc', 'abc-', 'a__b', 'a-_b', 'a b', 'a.b', 'abç', 'a/b', '../x']) {
      expect(validateUsername(bad).ok).toBe(false);
    }
  });

  it('refuses reserved and staff sounding names', () => {
    for (const bad of [
      'admin',
      'Admin',
      'hack-club',
      'hackclub_fan',
      'embassy',
      'support',
      'staff',
      'moderator',
      'sta-ff',
      'the_admin',
      'settings'
    ]) {
      expect(validateUsername(bad)).toEqual({ ok: false, error: 'That username is reserved.' });
    }
  });

  it('refuses offensive names, including disguised ones', () => {
    for (const bad of ['shit', 'sh1t', 'f-u-c-k', 'xfuckx', 'big_ass', 'porn99']) {
      expect(validateUsername(bad).ok).toBe(false);
    }
  });

  it('leaves innocent words that contain bad ones alone', () => {
    for (const fine of ['scunthorpe', 'therapist', 'classic', 'peacock', 'shitake', 'essex']) {
      expect(containsOffensiveWord(fine)).toBe(false);
    }
    expect(containsOffensiveWord('i passed my class assignment')).toBe(false);
    expect(containsOffensiveWord('you are a bitch.')).toBe(true);
  });
});
