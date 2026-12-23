import { createHmac, timingSafeEqual } from "node:crypto";
import logger from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  getLinkedAccount,
  readWindowProjectRows,
  sumArchivedSeconds,
  sumClaimedSeconds
} from "@/lib/hackatime";
import { readProjectTimes, type ProjectTimes } from "@/lib/projectTimes";

export const thesisHackatimeMaxBodyBytes = 16 * 1024;

const signatureWindowSeconds = 300;
const maxProjects = 20;
const maxWindowDays = 400;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

const seenSignatures = new Map<string, number>();

export type ThesisHackatimeRequest = {
  maker: { hackatimeId?: string; slackId?: string; email?: string };
  projects: string[];
  start: string;
  end: string;
  ranges: boolean;
};

export type ThesisHackatimeProject = Partial<ProjectTimes> & {
  name: string;
  seconds: number;
  days: Record<string, number> | null;
  ai_seconds: number | null;
  archived_seconds?: number;
};

export type ThesisHackatimeResult =
  | { status: 200; body: { state: string; projects: ThesisHackatimeProject[] } }
  | { status: 502; body: { error: "hackatime_unavailable" } };

export async function verifyThesisSignature(
  secret: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  rawBody: string,
  nowMs: number = Date.now()
): Promise<boolean> {
  if (!timestampHeader || !signatureHeader || !/^\d+$/.test(timestampHeader)) return false;
  const timestamp = Number(timestampHeader);
  if (!Number.isSafeInteger(timestamp)) return false;
  if (Math.abs(nowMs / 1000 - timestamp) > signatureWindowSeconds) return false;

  const expected = createHmac("sha256", secret).update(`${timestampHeader}.${rawBody}`).digest();
  const givenHex = signatureHeader.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(givenHex)) return false;
  const given = Buffer.from(givenHex, "hex");
  if (!timingSafeEqual(given, expected)) return false;

  return claimSignature(expected.toString("hex"), nowMs);
}

// a signature is good for 300 seconds either side of now, so it is remembered for twice that
const replayTtlSeconds = signatureWindowSeconds * 2;

// two replicas share the redis key; with no REDIS_URL, or when redis errors, this instance remembers it alone
async function claimSignature(key: string, nowMs: number): Promise<boolean> {
  if (process.env.REDIS_URL) {
    try {
      const { redis } = await import("@/lib/redis");
      return (await redis.set(`thesis:replay:${key}`, "1", "EX", replayTtlSeconds, "NX")) === "OK";
    } catch (error) {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, "thesis_replay_degraded");
    }
  }
  for (const [seen, seenAt] of seenSignatures) {
    if (nowMs - seenAt > replayTtlSeconds * 1000) seenSignatures.delete(seen);
  }
  if (seenSignatures.has(key)) return false;
  seenSignatures.set(key, nowMs);
  return true;
}

export function resetThesisReplayCache(): void {
  seenSignatures.clear();
}

function readOptionalString(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "" || value.length > 320) return null;
  return value.trim();
}

function parseDay(value: unknown): string | null {
  if (typeof value !== "string" || !dayPattern.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return null;
  return value;
}

export function parseThesisHackatimeRequest(payload: unknown): ThesisHackatimeRequest | null {
  if (typeof payload !== "object" || payload === null) return null;
  const record = payload as Record<string, unknown>;
  const makerRaw = record.maker;
  if (typeof makerRaw !== "object" || makerRaw === null) return null;
  const makerRecord = makerRaw as Record<string, unknown>;
  const hackatimeId = readOptionalString(makerRecord.hackatime_id);
  const slackId = readOptionalString(makerRecord.slack_id);
  const email = readOptionalString(makerRecord.email);
  if (hackatimeId === null || slackId === null || email === null) return null;
  if (!hackatimeId && !slackId && !email) return null;

  const projectsRaw = record.projects;
  if (!Array.isArray(projectsRaw) || projectsRaw.length < 1 || projectsRaw.length > maxProjects) {
    return null;
  }
  const projects: string[] = [];
  for (const entry of projectsRaw) {
    if (typeof entry !== "string" || entry.trim() === "" || entry.length > 200) return null;
    projects.push(entry);
  }

  const start = parseDay(record.start);
  const end = parseDay(record.end);
  if (!start || !end || start > end) return null;
  const spanDays = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000;
  if (spanDays + 1 > maxWindowDays) return null;

  if (record.ranges !== undefined && typeof record.ranges !== "boolean") return null;

  return {
    maker: { hackatimeId, slackId, email },
    projects,
    start,
    end,
    ranges: record.ranges === true
  };
}

async function findMakerId(maker: ThesisHackatimeRequest["maker"]): Promise<string | null> {
  const conditions = [
    maker.hackatimeId ? { hackatimeUid: maker.hackatimeId } : null,
    maker.slackId ? { slackId: maker.slackId } : null,
    maker.email ? { email: { equals: maker.email, mode: "insensitive" as const } } : null
  ].filter((condition) => condition !== null);
  const makerIds = await Promise.all(
    conditions.map(async (condition) => {
      const user = await prisma.user.findFirst({ where: condition, select: { id: true } });
      return user?.id ?? null;
    })
  );
  const [firstId] = makerIds;
  if (!firstId || makerIds.some((makerId) => makerId !== firstId)) return null;
  return firstId;
}

export async function readThesisHackatime(
  request: ThesisHackatimeRequest
): Promise<ThesisHackatimeResult> {
  const makerId = await findMakerId(request.maker);
  if (!makerId) return { status: 200, body: { state: "unknown_user", projects: [] } };

  const linked = await getLinkedAccount(makerId);
  if (!linked) return { status: 200, body: { state: "not_linked", projects: [] } };

  const read = await readWindowProjectRows(linked.accessToken, request.start, request.end, {
    includeArchived: request.ranges
  });
  if (read.kind === "expired") return { status: 200, body: { state: "token_expired", projects: [] } };
  if (read.kind === "unavailable") {
    return { status: 502, body: { error: "hackatime_unavailable" } };
  }

  const times = request.ranges
    ? await readProjectTimes(linked, read.rows, request.projects, request.start, request.end)
    : null;
  const projects = request.projects.map((name) => ({
    name,
    seconds: Math.round(sumClaimedSeconds(read.rows, [name])),
    days: null,
    ai_seconds: null,
    ...times?.get(name),
    ...(times ? { archived_seconds: Math.round(sumArchivedSeconds(read.rows, [name])) } : {})
  }));
  return { status: 200, body: { state: "ok", projects } };
}

