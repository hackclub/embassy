export const UPLOAD_PREFIXES = ["thumbnails", "journals", "shop"] as const;

export type UploadPrefix = (typeof UPLOAD_PREFIXES)[number];

export function isUploadPrefix(value: unknown): value is UploadPrefix {
  return (
    typeof value === "string" &&
    (UPLOAD_PREFIXES as readonly string[]).includes(value)
  );
}
