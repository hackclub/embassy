// Kept out of image-upload.ts so the cleanup path and its tests don't pull in
// sharp. storeImageUpload re-checks these server-side.
export const UPLOAD_PREFIXES = ["thumbnails", "journals", "shop"] as const;

export type UploadPrefix = (typeof UPLOAD_PREFIXES)[number];

export function isUploadPrefix(value: unknown): value is UploadPrefix {
  return (
    typeof value === "string" &&
    (UPLOAD_PREFIXES as readonly string[]).includes(value)
  );
}
