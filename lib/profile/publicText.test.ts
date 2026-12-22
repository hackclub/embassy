import { describe, expect, it } from 'bun:test';
import { validateBio } from './customise';
import { checkPublicText, containsContactDetails, containsLink } from './publicText';

describe('contact details', () => {
  it('catches email addresses', () => {
    for (const text of [
      'mail me: kid@example.com',
      'kid @ example.co.uk',
      'kid (at) example dot com',
      'kid at example dot com',
      'ｋｉｄ＠ｅｘａｍｐｌｅ．ｃｏｍ'
    ]) {
      expect(containsContactDetails(text)).toBe(true);
    }
  });

  it('catches phone numbers', () => {
    for (const text of [
      '+1 (555) 123-4567',
      '+44 7700 900123',
      '07700 900123',
      '07700900123',
      '555-123-4567',
      '(555) 123 4567',
      'call 555-1234',
      '98765 43210',
      '06 12 34 56 78',
      '555\u200b-123\u200b-4567'
    ]) {
      expect(containsContactDetails(text)).toBe(true);
    }
  });

  it('leaves ordinary writing and numbers alone', () => {
    for (const text of [
      'Coding since 2019',
      'made this in 2024 2025 2026',
      'active 2019-2026',
      'born on 2026-12-22 build',
      'runs on v10.15.7 and 1.2.3',
      'I have 1000000 pixels and 12,500 lines',
      'resolution 1920x1080 at 144 hz',
      'I am good at games dot matrix',
      'follow @pixelotter',
      'level 100 200 300'
    ]) {
      expect(containsContactDetails(text)).toBe(false);
    }
  });

  it('is applied to bios and comments alike', () => {
    expect(validateBio('text 07700 900123').ok).toBe(false);
    expect(checkPublicText('a@b.example.com', { maxLength: 280, noun: 'comment' }).ok).toBe(false);
  });
});

describe('links', () => {
  it('catches links, plain or disguised', () => {
    for (const text of [
      'https://example.com',
      'ftp://host',
      'www.something',
      'see example.com now',
      'join discord.gg/abc',
      'youtu.be/xyz',
      'my site is kid.hackclub.app',
      'example dot com',
      'example (dot) com',
      'example[.]com',
      'ｅｘａｍｐｌｅ．ｃｏｍ',
      'exam\u200dple.com',
      'example。com',
      'somewhere.zz/path'
    ]) {
      expect(containsLink(text)).toBe(true);
    }
  });

  it('leaves ordinary writing alone', () => {
    for (const text of [
      'nice work. love the colours',
      'e.g. this, i.e. that',
      'built with node.js and main.rs',
      'see readme.md in v1.2.3',
      'connect the dot matrix',
      'and/or 1.5/2',
      'so cool...really'
    ]) {
      expect(containsLink(text)).toBe(false);
    }
  });

  it('is only refused where asked', () => {
    const limits = { maxLength: 280, noun: 'comment' };
    expect(checkPublicText('example.com', { ...limits, noLinks: true }).ok).toBe(false);
    expect(checkPublicText('example.com', limits).ok).toBe(true);
  });
});
