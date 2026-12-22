import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test';

let blocked: string[] = [];
let stored: unknown = null;
const database = {
  prisma: {
    profileEmojiBlock: { findMany: async () => blocked.map((name) => ({ name })) },
    makerProfile: { findUnique: async () => ({ stickers: stored }) }
  }
};
mock.module('@/lib/prisma', () => database);
mock.module('../prisma', () => database);

const host = 'https://emoji.slack-edge.com/T1';
const list: Record<string, string> = {
  yay: `${host}/yay/a.gif`,
  hooray: 'alias:yay',
  party: `${host}/party/b.png`,
  "claw'd": `${host}/clawd/f.gif`,
  shit: `${host}/shit/c.png`,
  innocent: 'alias:shit',
  catshitparty: `${host}/joined/e.png`,
  evil: 'https://emoji.slack-edge.com.evil.example/x.png',
  plain: 'http://emoji.slack-edge.com/x.png',
  loop: 'alias:loop',
  standard: 'alias:smile',
  moved: `${host}/moved/d.png`
};

const gif = Buffer.from('R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=', 'base64');
let slackUp = true;
const realFetch = globalThis.fetch;
const fetched: { url: string; redirect?: RequestRedirect }[] = [];
globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.endsWith('/emoji.list')) {
    return slackUp
      ? Response.json({ ok: true, emoji: list })
      : Response.json({ ok: false, error: 'fatal_error' });
  }
  fetched.push({ url, redirect: init?.redirect });
  if (url.includes('/moved/')) {
    return new Response(null, { status: 302, headers: { location: 'https://evil.example/' } });
  }
  if (url.includes('/party/')) return new Response('<svg onload="x"/>');
  return new Response(gif, { headers: { 'content-type': 'text/html' } });
}) as typeof fetch;

const previousToken = process.env.SLACK_BOT_TOKEN;
let tokens = 0;
// the list is cached per token, so each test gets its own
beforeEach(() => {
  process.env.SLACK_BOT_TOKEN = `emoji-test-${tokens++}`;
  blocked = [];
  stored = null;
  slackUp = true;
  fetched.length = 0;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  process.env.SLACK_BOT_TOKEN = previousToken;
});

const { emojiSearchOn, emojiSource, searchEmoji, visibleEmoji } = await import('./emoji');
const { emojiForSave } = await import('./emojiSave');
const { fetchEmojiImage, sniffImageType } = await import('./emojiImage');
const { storedStickers, validateStickers } = await import('./stickers');
const { GET } = await import('../../app/u/emojiPictures/[name]/route');

const at = { x: 5, y: 5, rotate: 0, scale: 1 };

const get = (name: string, headers: Record<string, string> = {}) =>
  GET(new Request(`http://localhost/u/emojiPictures/${name}`, { headers }), {
    params: Promise.resolve({ name })
  });

describe('emoji names', () => {
  it('refuses a rude word joined into a longer name', () => {
    expect(emojiSource('catshitparty', list)).toBeNull();
    expect(emojiSource('party', list)).not.toBeNull();
  });

  it('follows aliases and passes only clean names on the exact host', () => {
    expect(emojiSource('hooray', list)).toBe(list.yay!);
    for (const name of [
      'shit',
      'innocent',
      'evil',
      'plain',
      'loop',
      'standard',
      'gone',
      'toString'
    ])
      expect(emojiSource(name, list)).toBeNull();
    expect(emojiSource('../yay', list)).toBeNull();
  });

  it('blocks a name and every other name for its picture, at once', async () => {
    expect([...(await visibleEmoji(['yay', 'hooray', 'party']))!.keys()]).toHaveLength(3);
    blocked = ['hooray'];
    expect([...(await visibleEmoji(['yay', 'hooray', 'party']))!.keys()]).toEqual(['party']);
    expect(await searchEmoji('a')).toEqual(['party', "claw'd"]);
  });

  it('finds a name with an apostrophe however it is typed, and serves it', async () => {
    for (const query of ["claw'd", 'claw\u2019d', 'clawd', ":claw'd:"]) {
      expect(await searchEmoji(query)).toEqual(["claw'd"]);
    }
    expect((await get("claw'd")).status).toBe(200);
  });

  it('is off without a token', async () => {
    process.env.SLACK_BOT_TOKEN = '';
    expect(emojiSearchOn()).toBe(false);
    expect(await searchEmoji('yay')).toEqual([]);
    expect(await visibleEmoji(['yay'])).toBeNull();
  });
});

describe('saved emoji', () => {
  const yay = { ...at, sticker: 'emoji:yay' };

  it('saves by a listed name only, and leaves out what is no longer listed', () => {
    const allowed = new Set(['yay']);
    expect(validateStickers([yay], 0, allowed).ok).toBe(true);
    for (const sticker of ['emoji:gone', 'emoji:', `emoji:${list.yay}`])
      expect(validateStickers([{ ...at, sticker }], 0, allowed).ok).toBe(false);
    expect(storedStickers([yay, { ...at, sticker: 'emoji:gone' }], 0, allowed)).toEqual([yay]);
  });

  it('keeps saved emoji when the list cannot be loaded', async () => {
    slackUp = false;
    stored = [yay];
    const emoji = await emojiForSave('user', [{ ...at, sticker: 'heidi' }]);
    expect(emoji.withKept([{ ...at, sticker: 'heidi' }])).toEqual([
      { ...at, sticker: 'heidi' },
      yay
    ]);
  });
});

describe('emoji pictures', () => {
  it('reads the type from the bytes and never accepts svg', () => {
    expect(sniffImageType(gif)).toBe('image/gif');
    expect(sniffImageType(Buffer.from('<svg xmlns="x"/>'))).toBeNull();
  });

  it('follows no redirect and drops anything too big or not an image', async () => {
    expect(await fetchEmojiImage(`${host}/moved/d.png`)).toBeNull();
    expect(fetched).toEqual([{ url: `${host}/moved/d.png`, redirect: 'manual' }]);
    expect(await fetchEmojiImage(`${host}/party/b.png`)).toBeNull();
  });

  it('serves with revalidation, and stops as soon as the name is blocked', async () => {
    const first = await get('yay');
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('image/gif');
    expect(first.headers.get('x-content-type-options')).toBe('nosniff');
    expect(first.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    const etag = first.headers.get('etag')!;
    expect((await get('yay', { 'if-none-match': etag })).status).toBe(304);
    blocked = ['yay'];
    expect((await get('yay', { 'if-none-match': etag })).status).toBe(404);
    expect((await get('evil')).status).toBe(404);
    expect(fetched.map(({ url }) => url)).toEqual([list.yay!]);
  });
});
