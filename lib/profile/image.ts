import { GetObjectCommand } from '@aws-sdk/client-s3';
import { fetchPublicImage } from '../avatar';
import { getR2Config, r2Client } from '../r2';
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from '../rate-limit';

const maxAvatarBytes = 2 * 1024 * 1024;

// no svg: it would run script on our origin when opened directly
const rasterTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp'
]);

export function notFoundImage() {
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

export async function imageQuota(request: Request): Promise<Response | null> {
  const quota = await rateLimit(request, RATE_LIMITS.profileImages);
  return quota.allowed ? null : createRateLimitResponse(quota);
}

// short lived, so switching a profile off takes effect quickly. a private one is only for its
// maker, so no shared cache may keep it
function imageResponse(body: BodyInit, type: string, isPrivate: boolean) {
  return new Response(body, {
    headers: {
      'Content-Type': type,
      'Cache-Control': isPrivate ? 'private, no-store' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

export async function proxyAvatar(source: string, isPrivate: boolean): Promise<Response> {
  try {
    const upstream = await fetchPublicImage(source);
    const type = upstream?.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
    if (!upstream?.ok || !rasterTypes.has(type)) return notFoundImage();
    const bytes = await upstream.arrayBuffer();
    if (bytes.byteLength === 0 || bytes.byteLength > maxAvatarBytes) return notFoundImage();
    return imageResponse(bytes, type, isPrivate);
  } catch {
    return notFoundImage();
  }
}

export async function proxyStoredImage(key: string, isPrivate: boolean): Promise<Response> {
  const config = getR2Config();
  if (!config) return notFoundImage();
  try {
    const object = await r2Client(config).send(
      new GetObjectCommand({ Bucket: config.bucket, Key: key }),
      { abortSignal: AbortSignal.timeout(15_000) }
    );
    const body = object.Body?.transformToWebStream();
    return body ? imageResponse(body, 'image/webp', isPrivate) : notFoundImage();
  } catch {
    return notFoundImage();
  }
}
