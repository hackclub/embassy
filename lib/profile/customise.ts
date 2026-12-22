import { containsOffensiveWord } from '../wordCheck';
import { checkPublicText } from './publicText';

export const bioMaxLength = 160;
export const linkMaxCount = 4;
export const linkMaxLength = 200;

export const accents = ['violet', 'pink', 'blue', 'green', 'orange', 'red'] as const;

export type Accent = (typeof accents)[number];

export function isAccent(value: string): value is Accent {
  return (accents as readonly string[]).includes(value);
}

export function accentFrom(value: string): Accent {
  return isAccent(value) ? value : 'violet';
}

export function validateBio(
  input: string
): { ok: true; bio: string | null } | { ok: false; error: string } {
  const check = checkPublicText(input, { maxLength: bioMaxLength, noun: 'bio' });
  return check.ok ? { ok: true, bio: check.text || null } : check;
}

export function safeProfileLink(input: string): string | null {
  if (!URL.canParse(input)) return null;
  const url = new URL(input);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || !url.hostname.includes('.')) return null;
  return url.href.length <= linkMaxLength ? url.href : null;
}

export function linkLabel(url: string): string {
  return new URL(url).hostname;
}

const messengerHosts = ['wa.me', 'whatsapp.com', 'signal.me'];

function sharesContact(hostname: string, rest: string): boolean {
  if (messengerHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))) return true;
  let readable = rest;
  try {
    readable = decodeURIComponent(rest);
  } catch {}
  return /[^\s/@]+@[^\s/@]+\.[a-z]{2,}/i.test(readable) || /(^|[^\d])\+\d{8,}/.test(readable);
}

export function validateLinks(
  inputs: string[]
): { ok: true; links: string[] } | { ok: false; error: string } {
  const filled = inputs.map((input) => input.trim()).filter(Boolean);
  if (filled.length > linkMaxCount) {
    return { ok: false, error: `Add up to ${linkMaxCount} links.` };
  }
  const links: string[] = [];
  for (const input of filled) {
    const url = safeProfileLink(input);
    if (!url) {
      return { ok: false, error: 'Links must be full web addresses, like https://example.com.' };
    }
    const { hostname, pathname, search, hash } = new URL(url);
    if (sharesContact(hostname, `${pathname} ${search} ${hash}`)) {
      return { ok: false, error: 'Leave out links with an email address or phone number.' };
    }
    if (containsOffensiveWord(`${hostname} ${pathname}`)) {
      return { ok: false, error: 'One of those links is not allowed.' };
    }
    if (!links.includes(url)) links.push(url);
  }
  return { ok: true, links };
}
