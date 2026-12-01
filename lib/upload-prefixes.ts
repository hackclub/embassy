export const uploadPrefixes = [
  "thumbnails",
  "journals",
  "shop",
  "zines",
] as const;

export type UploadPrefix = (typeof uploadPrefixes)[number];

export function isUploadPrefix(value: unknown): value is UploadPrefix {
  return (
    typeof value === "string" &&
    (uploadPrefixes as readonly string[]).includes(value)
  );
}
