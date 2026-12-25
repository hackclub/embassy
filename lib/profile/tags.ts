import { containsOffensiveWord } from '../wordCheck';
import { cleanText } from './publicText';

export const tagNameMaxLength = 24;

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
