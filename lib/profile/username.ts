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

export type UsernameCheck = { ok: true; username: string } | { ok: false; error: string };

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

export function validateUsername(input: string): UsernameCheck {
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
  const collapsed = username.replace(/[_-]/g, '');
  if (reservedNames.has(collapsed) || reservedAnywhere.some((word) => collapsed.includes(word))) {
    return { ok: false, error: 'That username is reserved.' };
  }
  if (containsOffensiveWord(username)) {
    return { ok: false, error: 'Pick a different username.' };
  }
  return { ok: true, username };
}
