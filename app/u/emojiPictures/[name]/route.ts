import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { emojiNamePattern, visibleEmoji } from '@/lib/profile/emoji';
import { fetchEmojiImage } from '@/lib/profile/emojiImage';
import { notFoundImage } from '@/lib/profile/image';
import { createRateLimitResponse, rateLimit, RATE_LIMITS } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const quota = await rateLimit(request, RATE_LIMITS.emojiPictures);
  if (!quota.allowed) return createRateLimitResponse(quota);
  const { name } = await params;
  if (!emojiNamePattern.test(name)) return notFoundImage();
  const url = (await visibleEmoji([name]))?.get(name);
  if (!url) return notFoundImage();

  const still = new URL(request.url).searchParams.has('still');
  const etag = `"${createHash('sha256').update(`${still} ${url}`).digest('hex').slice(0, 32)}"`;
  // browsers keep the bytes but ask every time, so a blocked emoji stops being served at once
  const headers = {
    'Cache-Control': 'public, max-age=0, must-revalidate',
    ETag: etag,
    'X-Content-Type-Options': 'nosniff'
  };
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers });
  }

  const image = await fetchEmojiImage(url);
  if (!image) return notFoundImage();
  let { bytes, type } = image;
  if (still) {
    try {
      // without the animated option only the first frame is read
      bytes = await sharp(bytes, { limitInputPixels: 4_000_000 }).png().toBuffer();
      type = 'image/png';
    } catch {
      return notFoundImage();
    }
  }
  return new Response(new Uint8Array(bytes), { headers: { ...headers, 'Content-Type': type } });
}
