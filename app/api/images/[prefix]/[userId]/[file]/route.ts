import { NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2Config, r2Client } from "@/lib/r2";
import { rateLimit, RATE_LIMITS, createRateLimitResponse } from "@/lib/rate-limit";
import { isUploadPrefix } from "@/lib/upload-prefixes";

export const runtime = "nodejs";

const SEGMENT = /^[a-zA-Z0-9_-]+$/;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ prefix: string; userId: string; file: string }> },
) {
  const rl = await rateLimit(request, RATE_LIMITS.images);
  if (!rl.allowed) return createRateLimitResponse(rl);
  const { prefix, userId, file } = await params;
  // Same validator the uploader uses, so a prefix can't be accepted on
  // write and then 404 on read.
  if (!isUploadPrefix(prefix) || !SEGMENT.test(userId) || !/^[a-f0-9]{32}\.webp$/.test(file)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const config = getR2Config();
  if (!config) return new NextResponse("Storage not configured", { status: 503 });
  const key = `${prefix}/${userId}/${file}`;
  const client = r2Client(config);
  try {
    // Conditional GET: the uploader stores these with an immutable
    // Cache-Control, so a revalidation round-trip that returns 304 is the
    // common case and currently costs a full object transfer.
    const ifNoneMatch = request.headers.get("if-none-match");
    const object = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }), {
      abortSignal: AbortSignal.timeout(15_000),
    });
    const etag = object.ETag;
    if (ifNoneMatch && etag && ifNoneMatch === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: {
          ETag: etag,
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }
    // Stream rather than buffering the whole image: transformToWebStream hands
    // the response body straight through instead of allocating a second copy
    // per concurrent request.
    const body = object.Body?.transformToWebStream();
    if (!body) return new NextResponse("Not found", { status: 404 });
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": object.ContentType ?? "image/webp",
        ...(typeof object.ContentLength === "number"
          ? { "Content-Length": String(object.ContentLength) }
          : {}),
        ...(etag ? { ETag: etag } : {}),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    if (name === "NoSuchKey" || name === "404" || name === "NotFound") {
      return new NextResponse("Not found", { status: 404 });
    }
    return new NextResponse("Storage error", { status: 502 });
  }
}
