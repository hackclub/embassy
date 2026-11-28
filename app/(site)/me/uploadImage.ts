export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type UploadPrefix = "thumbnails" | "journals" | "shop" | "zines";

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

  const response = await fetch("/api/uploads", {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Upload-Prefix": prefix,
    },
    body: file,
  });
  const result = (await response.json()) as {
    publicUrl?: string;
    error?: string;
  };
  if (!response.ok || !result.publicUrl) {
    throw new Error(result.error ?? "Upload failed. Try again.");
  }
  return result.publicUrl;
}

export function markdownFor(url: string, filename: string): string {
  const alt = filename.replace(/\.[a-z0-9]+$/i, "").slice(0, 60) || "image";
  return `![${alt}](${url})`;
}
