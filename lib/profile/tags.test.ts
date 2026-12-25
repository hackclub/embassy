import { describe, expect, it } from 'bun:test';
import { bioMaxLength, validateBio, validateLinks } from './customise';
import { validateTagName } from './tags';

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
  it('checks awarded tag names', () => {
    expect(validateTagName(' Early  bird ')).toEqual({ ok: true, name: 'Early bird' });
    expect(validateTagName('x').ok).toBe(false);
    expect(validateTagName('shit').ok).toBe(false);
  });
});
