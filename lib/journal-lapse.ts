import { getLinkedAccount, fetchMyTimelapses, type LapseTimelapse } from "@/lib/lapse";

export type LapseEvidenceInput = {
  id: string;
  title: string;
  playbackUrl: string | null;
  thumbnailUrl: string | null;
  recordedAt: number;
  duration: number;
  hackatimeProject: string | null;
};

export type LapseEvidenceItem = LapseEvidenceInput;

export function asLapseEvidence(value: unknown): LapseEvidenceItem[] {
  if (!Array.isArray(value)) return [];
  const out: LapseEvidenceItem[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.title !== "string") continue;
    out.push({
      id: item.id,
      title: item.title,
      playbackUrl: typeof item.playbackUrl === "string" ? item.playbackUrl : null,
      thumbnailUrl: typeof item.thumbnailUrl === "string" ? item.thumbnailUrl : null,
      recordedAt: typeof item.recordedAt === "number" ? item.recordedAt : 0,
      duration: typeof item.duration === "number" ? item.duration : 0,
      hackatimeProject: typeof item.hackatimeProject === "string" ? item.hackatimeProject : null,
    });
  }
  return out;
}

function toEvidence(t: LapseTimelapse): LapseEvidenceItem {
  return {
    id: t.id,
    title: t.title,
    playbackUrl: t.playbackUrl,
    thumbnailUrl: t.thumbnailUrl,
    recordedAt: t.createdAt,
    duration: t.duration,
    hackatimeProject: t.hackatimeProject,
  };
}

export async function resolveLapseEvidence(
  userId: string,
  ids: string[],
): Promise<{ evidence: LapseEvidenceItem[]; resolvedAll: boolean }> {
  if (ids.length === 0) return { evidence: [], resolvedAll: true };
  const linked = await getLinkedAccount(userId);
  if (!linked) return { evidence: [], resolvedAll: false };
  const wanted = new Set(ids);
  const byId = new Map<string, LapseTimelapse>();
  let cursor: string | undefined;
  for (let page = 0; page < 5 && byId.size < wanted.size; page++) {
    const res = await fetchMyTimelapses(linked.accessToken, { cursor, limit: 100 });
    if (!res) return { evidence: [], resolvedAll: false };
    for (const t of res.timelapses) if (wanted.has(t.id)) byId.set(t.id, t);
    if (!res.nextCursor) break;
    cursor = res.nextCursor;
  }
  const evidence = ids
    .map((id) => byId.get(id))
    .filter((t): t is LapseTimelapse => Boolean(t))
    .map(toEvidence);
  return { evidence, resolvedAll: evidence.length === ids.length };
}

