import { describe, expect, it } from 'bun:test';
import { containsOffensiveWord } from '../wordCheck';
import { reservedMessage, validateUsername } from './username';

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
      expect(validateUsername(bad)).toEqual({ ok: false, error: reservedMessage });
    }
  });

  it('refuses lookalikes of reserved names', () => {
    for (const bad of [
      'admln',
      'adm1n',
      'adrnin',
      '4dmin',
      'a_d-m_i_n',
      'aadmmin',
      'the_adm1n',
      'ernbassy',
      'hackc1ub',
      'h4ckclub',
      'm0derator',
      '0fficial',
      'offiicial',
      'supp0rt',
      'supportt',
      'staf',
      '5taff',
      'ovvner',
      'rnod',
      'modd',
      'r00t',
      'he1p',
      'jo1n'
    ]) {
      expect([bad, validateUsername(bad)]).toEqual([bad, { ok: false, error: reservedMessage }]);
    }
  });

  it('keeps ordinary names, including ones close to short reserved words', () => {
    for (const fine of [
      'mood',
      'modern',
      'modem',
      'bjorn',
      'lily',
      'oliver',
      'adam',
      'adrian',
      'tearful',
      'helper',
      'supporter',
      'staffan',
      'pixel_cat1',
      'l33t-coder'
    ]) {
      expect([fine, validateUsername(fine).ok]).toEqual([fine, true]);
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
