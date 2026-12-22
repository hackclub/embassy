import { describe, expect, it } from 'bun:test';
import { bioMaxLength, validateBio, validateLinks } from './customise';
import { earnedTags, funTagFor, funTags, nextRollAt, pickFunTag, validateTagName } from './tags';

describe('bio', () => {
  it('stores plain single line text and strips invisible characters', () => {
    expect(validateBio('  I make\n\nrobots\u202e ')).toEqual({ ok: true, bio: 'I make robots' });
    expect(validateBio('   ')).toEqual({ ok: true, bio: null });
  });

  it('limits length and checks words', () => {
    expect(validateBio('a'.repeat(bioMaxLength)).ok).toBe(true);
    expect(validateBio('a'.repeat(bioMaxLength + 1)).ok).toBe(false);
    expect(validateBio('this is sh\u200bit').ok).toBe(false);
  });
});

describe('links', () => {
  it('keeps up to four web links', () => {
    expect(validateLinks(['https://example.com', '', 'http://a.example.dev/me'])).toEqual({
      ok: true,
      links: ['https://example.com/', 'http://a.example.dev/me']
    });
    const five = [1, 2, 3, 4, 5].map((number) => `https://example.com/${number}`);
    expect(validateLinks(five).ok).toBe(false);
  });

  it('refuses links that carry an email address or a phone number', () => {
    for (const link of [
      'https://wa.me/15550100200',
      'https://api.whatsapp.com/send?phone=15550100200',
      'https://example.com/?mail=someone%40example.com',
      'https://example.com/call/+15550100200'
    ]) {
      expect(validateLinks([link]).ok).toBe(false);
    }
    expect(validateLinks(['https://mastodon.example/@pixel', 'https://example.com/a%zz']).ok).toBe(true);
  });

  it('refuses other schemes, credentials and local names', () => {
    for (const link of [
      'javascript:alert(1)',
      'data:text/html,hi',
      'mailto:someone@example.com',
      ['https://', 'someone:word', '@example.com'].join(''),
      'http://localhost/',
      'example.com'
    ]) {
      expect(validateLinks([link]).ok).toBe(false);
    }
  });
});

describe('tags', () => {
  it('rerolls to a different fun tag and falls back to a stable one', () => {
    expect(pickFunTag(funTags[0], 0)).not.toBe(funTags[0]!);
    expect(funTags).toContain(funTagFor(null, 'someone'));
    expect(funTagFor(null, 'someone')).toBe(funTagFor(null, 'someone'));
    expect(funTagFor('#otter', 'someone')).toBe('#otter');
  });

  it('allows one reroll per day', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    expect(nextRollAt(null, now)).toBeNull();
    expect(nextRollAt(new Date('2026-12-22T00:00:00Z'), now)).not.toBeNull();
    expect(nextRollAt(new Date('2026-12-21T12:00:00Z'), now)).toBeNull();
  });

  it('earns tags from the public project count only', () => {
    expect(earnedTags(0)).toEqual([]);
    expect(earnedTags(1)).toEqual(['First ship']);
    expect(earnedTags(5)).toEqual(['5 ships']);
    expect(earnedTags(24)).toEqual(['10 ships']);
    expect(earnedTags(25)).toEqual(['25 ships']);
  });

  it('checks awarded tag names', () => {
    expect(validateTagName(' Early  bird ')).toEqual({ ok: true, name: 'Early bird' });
    expect(validateTagName('x').ok).toBe(false);
    expect(validateTagName('shit').ok).toBe(false);
  });
});
