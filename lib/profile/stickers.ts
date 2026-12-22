import { z } from "zod";

export type Sticker = {
  id: string;
  label: string;
  earnedAt: number;
  art: { src: string };
};

// the one list the picker and the server both read. art is a file made by a person
export const stickers: readonly Sticker[] = [
  {
    id: "hackClub",
    label: "Hack Club",
    earnedAt: 0,
    art: { src: "/hackclub.webp" },
  },
  { id: "heidi", label: "Heidi", earnedAt: 0, art: { src: "/heidi.webp" } },
  {
    id: "heidiLove",
    label: "Heidi love",
    earnedAt: 0,
    art: { src: "/heidi-love.png" },
  },
  { id: "coral", label: "Coral", earnedAt: 0, art: { src: "/coral.png" } },
  {
    id: "invader",
    label: "Invader",
    earnedAt: 0,
    art: { src: "/ttyBanner/invader.png" },
  },
  {
    id: "terminal",
    label: "Terminal",
    earnedAt: 0,
    art: { src: "/ttyBanner/icon.png" },
  },
  {
    id: "fallout",
    label: "Fallout stamp",
    earnedAt: 0,
    art: { src: "/fallout_stamp.png" },
  },
  {
    id: "embassy",
    label: "Embassy",
    earnedAt: 0,
    art: { src: "/embassy-logo.png" },
  },
  {
    id: "passport",
    label: "Passport",
    earnedAt: 1,
    art: { src: "/embassy-passport.png" },
  },
  {
    id: "straightPassport",
    label: "Passport, flat",
    earnedAt: 10,
    art: { src: "/embassy-passport-straight.png" },
  },
];

// a slack emoji is saved as this and its name, never as an address
export const emojiPrefix = "emoji:";

export function emojiNameOf(id: string): string | null {
  return id.startsWith(emojiPrefix) ? id.slice(emojiPrefix.length) : null;
}

export function emojiNamesIn(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, stickerMaxCount).flatMap((item) => {
    const id: unknown = item?.sticker;
    const name = typeof id === "string" ? emojiNameOf(id) : null;
    return name ? [name] : [];
  });
}

const noEmoji: ReadonlySet<string> = new Set();

// removed stickers still sit in saved pages and open editors, so they are dropped quietly
const retiredStickers = new Set(["heart", "star", "bolt"]);

export const stickerMaxCount = 12;

// percent of the content column. the page reaches past it on every side
export const stickerRange = {
  x: { min: -150, max: 250 },
  y: { min: -50, max: 250 },
  scale: { min: 0.6, max: 1.6 },
} as const;

export type StickerPlacement = {
  sticker: string;
  x: number;
  y: number;
  rotate: number;
  scale: number;
};

type Checked<Value> = { ok: true; value: Value } | { ok: false; error: string };

const round = (value: number) => Math.round(value * 100) / 100;
const within = ({ min, max }: { min: number; max: number }) =>
  z.number().min(min).max(max).transform(round);

const placementSchema = z.object({
  sticker: z.string(),
  x: within(stickerRange.x),
  y: within(stickerRange.y),
  rotate: z.number().int().min(-180).max(180),
  scale: within(stickerRange.scale),
});

function checkSticker(
  input: unknown,
  shipped: number,
  emoji: ReadonlySet<string>,
): Checked<StickerPlacement> {
  const parsed = placementSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "A sticker is out of bounds." };
  const emojiName = emojiNameOf(parsed.data.sticker);
  if (emojiName !== null) {
    return emoji.has(emojiName)
      ? { ok: true, value: parsed.data }
      : { ok: false, error: "One of those emoji is not available." };
  }
  const known = stickers.find(({ id }) => id === parsed.data.sticker);
  if (!known || shipped < known.earnedAt) {
    return { ok: false, error: "You have not earned one of those stickers." };
  }
  return { ok: true, value: parsed.data };
}

export function validateStickers(
  input: unknown,
  shipped: number,
  emoji = noEmoji,
): Checked<StickerPlacement[]> {
  if (!Array.isArray(input) || input.length > stickerMaxCount) {
    return { ok: false, error: `Use up to ${stickerMaxCount} stickers.` };
  }
  const value: StickerPlacement[] = [];
  for (const item of input) {
    if (retiredStickers.has(item?.sticker)) continue;
    const check = checkSticker(item, shipped, emoji);
    if (!check.ok) return check;
    value.push(check.value);
  }
  return { ok: true, value };
}

// what was saved is checked again on the way out: lists and ship counts change
export function storedStickers(
  stored: unknown,
  shipped: number,
  emoji = noEmoji,
): StickerPlacement[] {
  if (!Array.isArray(stored)) return [];
  return stored.slice(0, stickerMaxCount).flatMap((item) => {
    const check = checkSticker(item, shipped, emoji);
    return check.ok ? [check.value] : [];
  });
}
