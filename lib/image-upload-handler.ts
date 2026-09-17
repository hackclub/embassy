import { readImageBody, type UploadPrefix } from "./image-upload";

type Quota = { allowed: boolean; degraded?: boolean; resetTime?: number };
export type UploadDependencies = {
  getUser(): Promise<{ id: string } | null>;
  isEnabled(): boolean;
  checkIp(request: Request): Promise<Quota>;
  checkUser(userId: string): Promise<Quota>;
  store(input: { userId: string; prefix: UploadPrefix; body: Buffer }): Promise<string>;
};

function error(message: string, status: number) {
  return Response.json({ error: message }, { status });
}
function quotaResponse(quota: Quota): Response | null {
  // Even a mistakenly fail-open limiter cannot authorize a storage write.
  if (quota.degraded) return error("Image uploads are temporarily unavailable.", 503);
  if (quota.allowed) return null;
  return Response.json({ error: "Upload limit reached. Try again later." }, {
    status: 429,
    headers: { "Retry-After": String(Math.max(1, Math.ceil(((quota.resetTime ?? Date.now() + 60_000) - Date.now()) / 1000))) },
  });
}

export async function handleImageUpload(request: Request, deps: UploadDependencies): Promise<Response> {
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    return error("Cross-origin uploads are not allowed.", 403);
  }
  const user = await deps.getUser();
  if (!user) return error("Unauthorized", 401);
  if (!deps.isEnabled()) return error("Image uploads are not configured.", 503);
  const prefix = request.headers.get("x-upload-prefix");
  if (request.headers.get("content-type") !== "application/octet-stream" || (prefix !== "journals" && prefix !== "thumbnails")) {
    return error("Invalid upload request.", 400);
  }
  // Reserve both quotas before reading, decoding or storing. Failed attempts consume
  // the reservation too; no refund/race can produce more than 20 objects / 100 MiB
  // per user's quota window. Redis must be persistent and configured noeviction.
  try {
    const ipDenied = quotaResponse(await deps.checkIp(request));
    if (ipDenied) return ipDenied;
    const userDenied = quotaResponse(await deps.checkUser(user.id));
    if (userDenied) return userDenied;
  } catch {
    return error("Image uploads are temporarily unavailable.", 503);
  }
  try {
    const body = await readImageBody(request);
    const publicUrl = await deps.store({ userId: user.id, prefix, body });
    return Response.json({ publicUrl });
  } catch (cause) {
    const code = cause instanceof Error ? cause.message : "";
    if (code === "IMAGE_TOO_LARGE") return error("Image is too large (maximum 5 MB).", 413);
    if (code === "INVALID_IMAGE") return error("Use a valid PNG, JPEG, WebP, GIF or AVIF image of at most 20 megapixels.", 400);
    if (code === "UPLOAD_TIMEOUT") return error("Upload timed out. Try again.", 408);
    return error("Upload failed. Try again.", 500);
  }
}
