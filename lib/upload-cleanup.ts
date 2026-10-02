import { UPLOAD_PREFIXES, type UploadPrefix } from "./upload-prefixes";

export type UploadObject = { key: string; lastModified?: Date; etag?: string };
export type CleanupDependencies = {
  list(prefix: UploadPrefix, cursor?: string): Promise<{ objects: UploadObject[]; nextCursor?: string }>;
  isReferenced(key: string): Promise<boolean>;
  remove(object: UploadObject): Promise<void>;
};

/** Apply mode requires writes paused. */
export async function cleanupUnusedUploads(deps: CleanupDependencies, options: {
  prefix: UploadPrefix;
  cursor?: string;
  now?: Date;
  apply?: boolean;
  writesPaused?: boolean;
}) {
  if (options.apply && !options.writesPaused) throw new Error("WRITES_MUST_BE_PAUSED");
  const cutoff = (options.now ?? new Date()).getTime() - 7 * 24 * 60 * 60 * 1000;
  const page = await deps.list(options.prefix, options.cursor);
  const candidates: string[] = [];
  let deleted = 0;
  for (const object of page.objects) {
    if (!object.key.startsWith(`${options.prefix}/`) ||
      !new RegExp(
        // Derived from UPLOAD_PREFIXES: a hardcoded list here can silently stop
        // matching, which reports zero candidates and reads as "nothing to clean".
        `^(?:${UPLOAD_PREFIXES.join("|")})/[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+\\.(webp|png|jpg|jpeg|gif|avif)$`,
      ).test(object.key) ||
      !object.lastModified || !Number.isFinite(object.lastModified.getTime()) ||
      object.lastModified.getTime() >= cutoff || !object.etag) continue;
    if (await deps.isReferenced(object.key)) continue;
    candidates.push(object.key);
    if (options.apply) {
      await deps.remove(object);
      deleted++;
    }
  }
  return { candidates, deleted, nextCursor: page.nextCursor };
}
