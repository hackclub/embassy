// Split out of lib/ari.ts to break an import cycle: ari dynamically imports
// unified, which needs this. Declared in ari.ts it was undefined at init.

const LAPSE_LINK_LIMIT = 50;
const LAPSE_FALLBACK_BASE = "https://lapse.hackclub.com/timelapse/";

export function lapseLinksFromJournals(
  journals: ReadonlyArray<{ lapseEvidence: unknown }>,
): string[] {
  const links = new Set<string>();
  for (const entry of journals) {
    const evidence = entry?.lapseEvidence;
    if (!Array.isArray(evidence)) continue;
    for (const raw of evidence) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as { id?: unknown; playbackUrl?: unknown };
      const playback =
        typeof item.playbackUrl === "string" && item.playbackUrl.startsWith("http")
          ? item.playbackUrl
          : null;
      const id = typeof item.id === "string" && item.id.length > 0 ? item.id : null;
      const link = playback ?? (id ? `${LAPSE_FALLBACK_BASE}${id}` : null);
      if (!link) continue;
      links.add(link);
      if (links.size >= LAPSE_LINK_LIMIT) return [...links];
    }
  }
  return [...links];
}