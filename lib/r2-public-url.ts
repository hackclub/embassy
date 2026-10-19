export function imagePublicBase(): string | null {
  const explicit = (process.env.R2_PUBLIC_URL ?? "").trim();
  if (explicit) return explicit.replace(/\/+$/, "");

  const origin = (process.env.AUTH_URL ?? "").trim();
  if (!origin) return null;
  return `${origin.replace(/\/+$/, "")}/api/images`;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "::1"]);

const OWN_IMAGE_PATH = /^\/api\/images\//;

function hasSeparateCdn(): boolean {
  return Boolean((process.env.R2_PUBLIC_URL ?? "").trim());
}

export function isSelfHostedImageUrl(
  url: string | null | undefined,
  origin?: string | null,
): boolean {
  if (!url) return false;
  if (OWN_IMAGE_PATH.test(url)) return true;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (origin === undefined) {
    if (hasSeparateCdn()) return false;
    const base = imagePublicBase();
    if (!base) return false;
    try {
      return parsed.origin === new URL(base).origin;
    } catch {
      return false;
    }
  }

  try {
    return parsed.origin === new URL(origin ?? "").origin;
  } catch {
    return false;
  }
}

export function resolvePublicImageUrl(url: string | null | undefined): string | null | undefined {
  if (!url) return url;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (!LOOPBACK.has(parsed.hostname)) return url;

  const base = imagePublicBase();
  if (!base) return url;

  const key = parsed.pathname.replace(/^\/+/, "").replace(/^api\/images\/?/, "");
  return key ? `${base}/${key}` : url;
}
