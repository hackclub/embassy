import { isAccent, linkMaxCount, validateBio, validateLinks } from './customise';
import { isFont } from './fonts';
import { validateStickers } from './stickers';

export function checkProfileInput(input: unknown, shipped: number, emoji?: ReadonlySet<string>) {
  const raw = (input ?? {}) as Record<string, unknown>;
  const theme = (raw.theme ?? {}) as Record<string, unknown>;
  const fail = (error: string) => ({ ok: false as const, error });

  const bio = validateBio(String(raw.bio ?? ''));
  if (!bio.ok) return fail(bio.error);
  if (!Array.isArray(raw.links)) return fail(`Add up to ${linkMaxCount} links.`);
  const links = validateLinks(raw.links.slice(0, linkMaxCount + 1).map(String));
  if (!links.ok) return fail(links.error);

  const accent = String(theme.accent);
  if (!isAccent(accent)) return fail('Pick a colour from the list.');
  const font = theme.font;
  if (!isFont(font)) return fail('Pick a font from the list.');
  const stickers = validateStickers(raw.stickers, shipped, emoji);
  if (!stickers.ok) return fail(stickers.error);

  return {
    ok: true as const,
    data: {
      bio: bio.bio,
      links: links.links,
      accent,
      // who may use which banner is checked by the caller
      banner: String(theme.banner),
      font,
      stickers: stickers.value
    }
  };
}
