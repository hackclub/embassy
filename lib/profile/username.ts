import { containsOffensiveWord } from '../wordCheck';
import { usernameMaxLength, usernameMinLength } from './constants';

const usernamePattern = /^[a-z0-9]+([_-][a-z0-9]+)*$/;

// compared with separators removed, so "hack-club" matches "hackclub"
const reservedNames = new Set([
  'api',
  'auth',
  'guides',
  'invite',
  'join',
  'landing',
  'login',
  'logout',
  'me',
  'migrating',
  'monitoring',
  'oauth',
  'profile',
  'recipient',
  'settings',
  'signin',
  'signup',
  'slack',
  'submit',
  'track',
  'unsubscribe',
  'vote',
  'welcome',
  'explore',
  'shop',
  'administrator',
  'help',
  'helpdesk',
  'mod',
  'mods',
  'owner',
  'root',
  'security',
  'staff',
  'superadmin',
  'support',
  'system',
  'team',
  'teamhackclub',
  'flavortown',
  'hackatime',
  'hcb',
  'hq',
  'orpheus',
  'passport',
  'tty',
  'ysws',
  'anonymous',
  'deleted',
  'everyone',
  'here',
  'null',
  'unknown',
  'undefined'
]);

const reservedAnywhere = ['admin', 'embassy', 'hackclub', 'moderator', 'official'];

function readsAs(name: string): string {
  return name
    .replace(/[_-]/g, '')
    .replace(/0/g, 'o')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w')
    .replace(/[1l]/g, 'i');
}

const squeeze = (name: string) => name.replace(/(.)\1+/g, '$1');
const squeezeConsonants = (name: string) => name.replace(/([b-df-hj-np-tv-z])\1+/g, '$1');

// short words keep their vowels, or "mood" would read as "mod"
const reservedShort = new Set<string>();
const reservedLong = new Set<string>();
for (const word of reservedNames) {
  if (word.length < 5) reservedShort.add(readsAs(squeezeConsonants(word)));
  else reservedLong.add(squeeze(readsAs(word)));
}

function isReserved(username: string): boolean {
  const plain = username.replace(/[_-]/g, '');
  const squeezed = squeeze(readsAs(plain));
  return (
    reservedNames.has(plain) ||
    reservedShort.has(readsAs(squeezeConsonants(plain))) ||
    reservedLong.has(squeezed) ||
    reservedAnywhere.some(
      (word) => plain.includes(word) || squeezed.includes(squeeze(readsAs(word)))
    )
  );
}

export type UsernameCheck = { ok: true; username: string } | { ok: false; error: string };

export const reservedMessage = 'That username is reserved.';

export function normalizeUsername(input: string): string {
  return input.trim().toLowerCase();
}

export function isUsernameFormat(username: string): boolean {
  return (
    username.length >= usernameMinLength &&
    username.length <= usernameMaxLength &&
    usernamePattern.test(username)
  );
}

export function validateUsername(input: string, currentUsername?: string | null): UsernameCheck {
  const username = normalizeUsername(input);
  if (username.length < usernameMinLength || username.length > usernameMaxLength) {
    return {
      ok: false,
      error: `Use ${usernameMinLength} to ${usernameMaxLength} characters.`
    };
  }
  if (!usernamePattern.test(username)) {
    return {
      ok: false,
      error: 'Use letters a to z and numbers, with single _ or - between them.'
    };
  }
  // a name someone already has stays theirs, even if it became reserved later
  if (username !== currentUsername && isReserved(username)) {
    return { ok: false, error: reservedMessage };
  }
  if (containsOffensiveWord(username)) {
    return { ok: false, error: 'Pick a different username.' };
  }
  return { ok: true, username };
}
