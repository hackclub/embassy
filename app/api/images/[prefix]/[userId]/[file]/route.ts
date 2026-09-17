import { NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getR2Config, r2Client } from "@/lib/r2";

// Public image delivery. The bucket has no public r2.dev domain, so the app
// serves the normalized uploads itself under the configured R2_PUBLIC_URL.
export const runtime = "nodejs";

const PREFIXES = new Set(["thumbnails", "journals"]);
// Keys are `${prefix}/${userId}/${random}.webp`; strict whitelist per segment.
const SEGMENT = /^[a-zA-Z0-9_-]+$/;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ prefix: string; userId: string; file: string }> },
) {
  const { prefix, userId, file } = await params;
  if (!PREFIXES.has(prefix) || !SEGMENT.test(userId) || !/^[a-f0-9]{32}\.webp$/.test(file)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const config = getR2Config();
  if (!config) return new NextResponse("Storage not configured", { status: 503 });
  const key = `${prefix}/${userId}/${file}`;
  const client = r2Client(config);
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }), {
      abortSignal: AbortSignal.timeout(15_000),
    });
    const bytes = await object.Body!.transformToByteArray();
    return new NextResponse(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(bytes.length),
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
  } finally {
    client.destroy();
  }
}
