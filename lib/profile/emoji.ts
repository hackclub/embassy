import { prisma } from '../prisma';
import { slackCustomEmoji } from '../slack-emoji';
import { hidesOffensiveWord } from '../wordCheck';

// the only host an emoji picture is ever fetched from
const emojiHost = 'emoji.slack-edge.com';
export const emojiNamePattern = /^[a-z0-9_+'-]{1,100}$/;
const resultLimit = 30;
const popularNames = [
  'yay',
  'happy_orpheus',
  'blobhaj_party',
  'heidi-yay',
  'woah-dino',
  'hackclubpartyparrot',
  'rac_woah',
  '8bit-orpheus',
  'yay-dance',
  'blobhaj_heart'
];

export function emojiSearchOn(): boolean {
  return Boolean(process.env.SLACK_BOT_TOKEN?.trim());
}

// the picture behind a name, following aliases. every name on the way has to pass
export function emojiSource(name: string, list: Record<string, string>): string | null {
  const seen = new Set<string>();
  let current = name;
  while (!seen.has(current)) {
    seen.add(current);
    if (!emojiNamePattern.test(current) || hidesOffensiveWord(current)) return null;
    const value = Object.hasOwn(list, current) ? list[current]! : '';
    if (value.startsWith('alias:')) {
      current = value.slice('alias:'.length).toLowerCase();
      continue;
    }
    const url = URL.canParse(value) ? new URL(value) : null;
    const trusted =
      url?.protocol === 'https:' && url.host === emojiHost && !url.username && !url.password;
    return trusted ? url.href : null;
  }
  return null;
}

// never cached. a block covers the picture, so its other names go too
async function allowedSources(list: Record<string, string>) {
  const rows = await prisma.profileEmojiBlock.findMany({ select: { name: true } });
  const names = new Set(rows.map((row) => row.name));
  const pictures = new Set(rows.map((row) => emojiSource(row.name, list)));
  return (name: string) => {
    if (names.has(name)) return null;
    const url = emojiSource(name, list);
    return url && !pictures.has(url) ? url : null;
  };
}

// which of these names may be shown, or null when there is no emoji list to ask
export async function visibleEmoji(names: string[]): Promise<Map<string, string> | null> {
  if (names.length === 0) return new Map();
  const list = await slackCustomEmoji();
  if (!list) return null;
  const sourceOf = await allowedSources(list);
  return new Map(
    names.flatMap((name) => {
      const url = sourceOf(name);
      return url ? [[name, url] as const] : [];
    })
  );
}

// people leave the apostrophe out, and phones type a curly one
const withoutApostrophes = (text: string) => text.replace(/['\u2018\u2019]/g, '');

export async function searchEmoji(query: string): Promise<string[]> {
  const list = await slackCustomEmoji();
  if (!list) return [];
  const wanted = withoutApostrophes(
    query.trim().toLowerCase().replace(/^:|:$/g, '').slice(0, 100)
  );
  const rank = (name: string) => {
    const plain = withoutApostrophes(name);
    return plain === wanted ? 0 : plain.startsWith(wanted) ? 1 : 2;
  };
  const candidates = wanted
    ? Object.keys(list)
        .filter((name) => withoutApostrophes(name).includes(wanted))
        .sort((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b))
    : popularNames;
  const sourceOf = await allowedSources(list);
  const found: string[] = [];
  for (const name of candidates) {
    if (found.length >= resultLimit) break;
    if (sourceOf(name)) found.push(name);
  }
  return found;
}
