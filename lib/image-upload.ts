import sharp from "sharp";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 20_000_000;
export type UploadPrefix = "thumbnails" | "journals";

/** Bound bytes actually read, not client metadata; never use formData/arrayBuffer here. */
export async function readImageBody(request: Request): Promise<Buffer> {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_IMAGE_BYTES)) {
    throw new Error("IMAGE_TOO_LARGE");
  }
  if (!request.body) throw new Error("INVALID_IMAGE");
  const reader = request.body.getReader();
  // A fixed buffer also bounds overhead for adversarial one-byte/empty chunks.
  const buffer = Buffer.allocUnsafe(MAX_IMAGE_BYTES);
  let size = 0;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 15_000);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (timedOut) throw new Error("UPLOAD_TIMEOUT");
      if (done) break;
      if (value.byteLength > MAX_IMAGE_BYTES - size) throw new Error("IMAGE_TOO_LARGE");
      buffer.set(value, size);
      size += value.byteLength;
    }
    if (size === 0) throw new Error("INVALID_IMAGE");
    return buffer.subarray(0, size);
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
}

/** Decode raster pixels and create a fresh static image; never publish original bytes. */
export async function normalizeImage(input: Buffer): Promise<Buffer> {
  if (input.length > MAX_IMAGE_BYTES) throw new Error("IMAGE_TOO_LARGE");
  try {
    const image = sharp(input, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: "warning", pages: 1 });
    const metadata = await image.metadata();
    if (!metadata.format || !["png", "jpeg", "webp", "gif", "heif"].includes(metadata.format) ||
      (metadata.format === "heif" && metadata.compression !== "av1") ||
      !metadata.width || !metadata.height || metadata.width * metadata.height > MAX_IMAGE_PIXELS) {
      throw new Error("INVALID_IMAGE");
    }
    // First frame only. Default sharp output drops EXIF, XMP, ICC and comments.
    const output = await image.rotate().webp({ quality: 85, effort: 3 }).timeout({ seconds: 10 }).toBuffer();
    if (output.length > MAX_IMAGE_BYTES) throw new Error("IMAGE_TOO_LARGE");
    return output;
  } catch (error) {
    if (error instanceof Error && error.message === "IMAGE_TOO_LARGE") throw error;
    throw new Error("INVALID_IMAGE");
  }
}
