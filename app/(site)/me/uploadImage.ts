export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type UploadPrefix = "thumbnails" | "journals";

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

  const mintRes = await fetch("/api/uploads/mint", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contentType: file.type,
      sizeBytes: file.size,
      prefix,
    }),
  });
  const mint = (await mintRes.json()) as {
    uploadUrl?: string;
    publicUrl?: string;
    error?: string;
  };
  if (!mintRes.ok || !mint.uploadUrl || !mint.publicUrl) {
    throw new Error(mint.error ?? "Couldn't prepare the upload.");
  }
  const putRes = await fetch(mint.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!putRes.ok) throw new Error("Upload failed. Try again.");
  return mint.publicUrl;
}

export function markdownFor(url: string, filename: string): string {
  const alt = filename.replace(/\.[a-z0-9]+$/i, "").slice(0, 60) || "image";
  return `![${alt}](${url})`;
}
