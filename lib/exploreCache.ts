import { revalidateTag } from "next/cache";

export const exploreTag = "explore";

export const exploreRevalidateSeconds = 60;

// no request context in scripts and unit tests; the 60s ttl covers those
export function expireExplore(): void {
  try {
    revalidateTag(exploreTag, { expire: 0 });
  } catch {}
}
