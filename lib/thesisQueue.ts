import logger from "@/lib/logger";
import { isThesisEnabled } from "@/lib/thesis";

export type ThesisStageCounts = {
  t1: number;
  fraud: number;
  t2: number;
  t3: number;
};

const cacheMs = 60_000;
const timeoutMs = 5_000;

let cached: { counts: ThesisStageCounts | null; expiresAt: number } | null =
  null;

export function resetThesisQueueCache(): void {
  cached = null;
}

function parseCounts(body: unknown): ThesisStageCounts | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as Record<string, unknown>;
  const counts = {
    t1: record.t1,
    fraud: record.fraud,
    t2: record.t2,
    t3: record.t3,
  };
  const valid = Object.values(counts).every(
    (value) =>
      typeof value === "number" && Number.isInteger(value) && value >= 0,
  );
  return valid ? (counts as ThesisStageCounts) : null;
}

async function fetchCounts(
  fetchImpl: typeof fetch,
): Promise<ThesisStageCounts | null> {
  const baseUrl = process.env.THESIS_URL!.replace(/\/$/, "");
  const programId = encodeURIComponent(process.env.THESIS_PROGRAM_ID!);
  try {
    const response = await fetchImpl(
      `${baseUrl}/api/ingest/${programId}/queue`,
      {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${process.env.THESIS_SIGNING_SECRET}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      },
    );
    if (!response.ok) {
      logger.warn({ status: response.status }, "thesis_queue_counts_failed");
      return null;
    }
    const counts = parseCounts(await response.json());
    if (!counts) logger.warn({}, "thesis_queue_counts_malformed");
    return counts;
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "thesis_queue_counts_failed",
    );
    return null;
  }
}

export async function getThesisStageCounts(
  now: number = Date.now(),
  fetchImpl: typeof fetch = fetch,
): Promise<ThesisStageCounts | null> {
  if (!isThesisEnabled()) return null;
  if (cached && cached.expiresAt > now) return cached.counts;
  const counts = await fetchCounts(fetchImpl);
  cached = { counts, expiresAt: now + cacheMs };
  return counts;
}
