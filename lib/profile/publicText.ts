import { containsOffensiveWord } from '../wordCheck';

// invisible and direction-changing characters can hide words or scramble the page.
// the zero width joiner stays, emoji need it
const hiddenCharacters = /(?!\u200d)[\p{Cc}\p{Cf}]/gu;

export function cleanText(input: string): string {
  return input.replace(/\s+/g, ' ').replace(hiddenCharacters, '').trim();
}

const emailPatterns = [
  /[^\s@]+\s?@\s?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/i,
  // spelled out to get past the first one
  /[a-z0-9._+-]+\s*[[({]\s*at\s*[\])}]\s*[a-z0-9-]+/i,
  /[a-z0-9._+-]+\s+at\s+[a-z0-9-]+\s+dot\s+(com|net|org|edu|io|dev|me|uk|co)\b/i
];

// shapes people write phone numbers in. years, dates, versions and counts do not fit them
const phonePatterns = [
  /\+\s?\(?\d([\s().-]{0,2}\d){7,14}/,
  /(?<!\d)\d{9,15}(?!\d)/,
  /(?<!\d)(\(\d{3}\)|\d{3})[\s.-]{1,2}\d{3}[\s.-]?\d{4}(?!\d)/,
  /(?<!\d)\d{3}-\d{4}(?!\d)/,
  /(?<!\d)\d{5}[\s-]\d{5,6}(?!\d)/,
  /(?<!\d)\(?0\d{1,4}\)?([\s.-]\d{2,4}){2,4}(?!\d)/
];

// folds look-alike forms such as full width digits, and drops the joiner that could split a word
function foldedText(text: string): string {
  return cleanText(text.normalize('NFKC')).replaceAll('\u200d', '');
}

export function containsContactDetails(text: string): boolean {
  const plain = foldedText(text);
  return [...emailPatterns, ...phonePatterns].some((pattern) => pattern.test(plain));
}

// endings like .js, .py, .rs or .md are left out so file and library names still pass
const domainEndings =
  'com|net|org|edu|gov|io|dev|me|uk|co|app|xyz|gg|ai|sh|ly|be|tv|cc|club|site|online|tech|link|info|biz|page|fun|lol|top|shop|store|blog|us|ca|au|de|fr|nl|ru|cn|jp|br';

const linkPatterns = [
  /[a-z][a-z0-9+.-]*:\/\//i,
  /(?<![a-z0-9])www\.[a-z0-9-]/i,
  new RegExp(`[\\p{L}\\p{N}-]\\.(${domainEndings})(?![\\p{L}\\p{N}])`, 'iu'),
  // any other ending counts once a path follows it
  /[a-z0-9-]\.[a-z]{2,}\/[^\s/]/i
];

export function containsLink(text: string): boolean {
  const plain = foldedText(text)
    .replace(/\s*[[({]\s*(dot|\.)\s*[\])}]\s*/gi, '.')
    .replace(new RegExp(`\\s+dot\\s+(?=(${domainEndings})\\b)`, 'gi'), '.')
    .replaceAll('\u3002', '.');
  return linkPatterns.some((pattern) => pattern.test(plain));
}

export function checkPublicText(
  input: string,
  { maxLength, noun, noLinks }: { maxLength: number; noun: string; noLinks?: boolean }
): { ok: true; text: string } | { ok: false; error: string } {
  const text = cleanText(input);
  if ([...text].length > maxLength) {
    return { ok: false, error: `Keep your ${noun} under ${maxLength} characters.` };
  }
  if (containsContactDetails(text)) {
    return { ok: false, error: 'Leave out email addresses and phone numbers.' };
  }
  if (noLinks && containsLink(text)) return { ok: false, error: 'Leave out links.' };
  if (containsOffensiveWord(text)) return { ok: false, error: `Reword your ${noun}.` };
  return { ok: true, text };
}
