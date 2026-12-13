export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const uploadTimeoutMs = 60_000;
const uploadFailedMessage = "Upload failed. Try again.";
const slowConnectionMessage =
  "Upload timed out. Try again on a better connection.";

export type UploadPrefix = "thumbnails" | "journals" | "shop" | "zines";

export function uploadStatusMessage(status: number): string {
  if (status === 413) return "Image is too large (maximum 5 MB).";
  if (status === 408) return slowConnectionMessage;
  return uploadFailedMessage;
}

export async function uploadImageFile(
  file: File,
  prefix: UploadPrefix,
): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("That file isn't an image.");
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error("Image is too large (maximum 5 MB).");
  }

  let response: Response;
  try {
    response = await fetch("/api/uploads", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Upload-Prefix": prefix,
      },
      body: file,
      signal: AbortSignal.timeout(uploadTimeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new Error(slowConnectionMessage);
    }
    throw new Error(uploadFailedMessage);
  }

  const result = (await response.json().catch(() => null)) as {
    publicUrl?: string;
    error?: string;
  } | null;
  if (response.ok && typeof result?.publicUrl === "string" && result.publicUrl) {
    return result.publicUrl;
  }
  throw new Error(
    response.ok
      ? uploadFailedMessage
      : typeof result?.error === "string" && result.error
        ? result.error
        : uploadStatusMessage(response.status),
  );
}

export function markdownFor(url: string, filename: string): string {
  const alt = filename.replace(/\.[a-z0-9]+$/i, "").slice(0, 60) || "image";
  return `![${alt}](${url})`;
}
