import { containsOffensiveWord } from '../wordCheck';
import { highestMilestone, shipLabel } from './badges';
import { cleanText } from './publicText';

export const funTags = [
  '#potato',
  '#waffle',
  '#toaster',
  '#cactus',
  '#pigeon',
  '#noodle',
  '#pebble',
  '#biscuit',
  '#otter',
  '#teapot',
  '#pickle',
  '#mushroom',
  '#satellite',
  '#pancake',
  '#turnip',
  '#lighthouse'
];

export const tagNameMaxLength = 24;

const rerollMs = 24 * 60 * 60 * 1000;

export function pickFunTag(current?: string, random = Math.random()): string {
  const choices = funTags.filter((tag) => tag !== current);
  return choices[Math.floor(random * choices.length)]!;
}

// profiles claimed before fun tags existed still need one that never moves
export function funTagFor(stored: string | null, userId: string): string {
  if (stored && funTags.includes(stored)) return stored;
  let sum = 0;
  for (const character of userId) sum = (sum * 31 + character.charCodeAt(0)) >>> 0;
  return funTags[sum % funTags.length]!;
}

export function nextRollAt(rolledAt: Date | null, now = new Date()): Date | null {
  if (!rolledAt) return null;
  const next = new Date(rolledAt.getTime() + rerollMs);
  return next > now ? next : null;
}

export function rollCutoff(now: Date): Date {
  return new Date(now.getTime() - rerollMs);
}

// takes the number of projects on the public page, so a tag never says more than the page does
export function earnedTags(publicProjects: number): string[] {
  const milestone = highestMilestone(publicProjects);
  return milestone ? [shipLabel(milestone)] : [];
}

export function validateTagName(
  input: string
): { ok: true; name: string } | { ok: false; error: string } {
  const name = cleanText(input);
  const length = [...name].length;
  if (length < 2 || length > tagNameMaxLength) {
    return { ok: false, error: `Use 2 to ${tagNameMaxLength} characters.` };
  }
  if (containsOffensiveWord(name)) return { ok: false, error: 'Pick a different name.' };
  return { ok: true, name };
}
