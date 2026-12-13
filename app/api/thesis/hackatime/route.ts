import { isThesisEnabled } from "@/lib/thesis";
import { RATE_LIMITS, createRateLimitResponse, rateLimit } from "@/lib/rate-limit";
import { BodyTooLargeError, readBodyWithLimit } from "@/lib/http";
import {
  parseThesisHackatimeRequest,
  readThesisHackatime,
  thesisHackatimeMaxBodyBytes,
  verifyThesisSignature
} from "@/lib/thesis-hackatime";

export const dynamic = "force-dynamic";

function jsonResponse(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request): Promise<Response> {
  if (!isThesisEnabled()) return new Response(null, { status: 404 });

  const limit = await rateLimit(request, RATE_LIMITS.thesisHackatime);
  if (!limit.allowed) return createRateLimitResponse(limit);

  let raw: Uint8Array;
  try {
    raw = await readBodyWithLimit(request, thesisHackatimeMaxBodyBytes);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return jsonResponse({ error: "payload_too_large" }, 413);
    throw error;
  }
  const rawBody = new TextDecoder().decode(raw);

  const verified = await verifyThesisSignature(
    process.env.THESIS_SIGNING_SECRET!,
    request.headers.get("x-ari-timestamp"),
    request.headers.get("x-ari-signature"),
    rawBody
  );
  if (!verified) return jsonResponse({ error: "unauthorized" }, 401);

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }
  const parsed = parseThesisHackatimeRequest(payload);
  if (!parsed) return jsonResponse({ error: "invalid_request" }, 400);

  const result = await readThesisHackatime(parsed);
  return jsonResponse(result.body, result.status);
}
