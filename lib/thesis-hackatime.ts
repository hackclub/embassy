import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getLinkedAccount, readProjectDaySeconds } from "@/lib/hackatime";
import { dayKeyUTC } from "@/lib/daily-streak";

export const thesisHackatimeMaxBodyBytes = 16 * 1024;

const signatureWindowSeconds = 300;
const maxProjects = 20;
const maxWindowDays = 400;
const dayReadConcurrency = 8;
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

const seenSignatures = new Map<string, number>();

export type ThesisHackatimeRequest = {
  maker: { hackatimeId?: string; slackId?: string; email?: string };
  projects: string[];
  start: string;
  end: string;
};

export type ThesisHackatimeProject = {
  name: string;
  seconds: number;
  days: Record<string, number> | null;
  ai_seconds: number | null;
};

export type ThesisHackatimeResult =
  | { status: 200; body: { state: string; projects: ThesisHackatimeProject[] } }
  | { status: 502; body: { error: "hackatime_unavailable" } };

export function verifyThesisSignature(
  secret: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  rawBody: string,
  nowMs: number = Date.now()
): boolean {
  if (!timestampHeader || !signatureHeader || !/^\d+$/.test(timestampHeader)) return false;
  const timestamp = Number(timestampHeader);
  if (!Number.isSafeInteger(timestamp)) return false;
  if (Math.abs(nowMs / 1000 - timestamp) > signatureWindowSeconds) return false;

  const expected = createHmac("sha256", secret).update(`${timestampHeader}.${rawBody}`).digest();
  const given = Buffer.from(signatureHeader.trim().toLowerCase(), "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;

  for (const [seen, seenAt] of seenSignatures) {
    if (nowMs - seenAt > signatureWindowSeconds * 2000) seenSignatures.delete(seen);
  }
  const key = expected.toString("hex");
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

  return { maker: { hackatimeId, slackId, email }, projects, start, end };
}

function daysBetween(start: string, end: string): string[] {
  const cursor = new Date(`${start}T00:00:00.000Z`);
  const last = new Date(`${end}T00:00:00.000Z`);
  const days: string[] = [];
  while (cursor <= last) {
    days.push(dayKeyUTC(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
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

async function runWithConcurrency<Item>(
  items: Item[],
  limit: number,
  run: (item: Item) => Promise<void>
): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!;
      await run(item);
    }
  });
  await Promise.all(workers);
}

export async function readThesisHackatime(
  request: ThesisHackatimeRequest
): Promise<ThesisHackatimeResult> {
  const makerId = await findMakerId(request.maker);
  if (!makerId) return { status: 200, body: { state: "unknown_user", projects: [] } };

  const linked = await getLinkedAccount(makerId);
  if (!linked) return { status: 200, body: { state: "not_linked", projects: [] } };

  const days = daysBetween(request.start, request.end);
  const tasks = request.projects.flatMap((name, projectIndex) =>
    days.map((day) => ({ name, projectIndex, day }))
  );
  const perProject = request.projects.map(() => new Map<string, number>());
  const failure: { kind: "expired" | "unavailable" | null } = { kind: null };

  await runWithConcurrency(tasks, dayReadConcurrency, async (task) => {
    if (failure.kind) return;
    const read = await readProjectDaySeconds(linked.accessToken, task.name, task.day);
    if (read.kind === "expired") failure.kind = "expired";
    else if (read.kind === "unavailable") failure.kind = "unavailable";
    else if (read.seconds > 0) {
      perProject[task.projectIndex]!.set(task.day, Math.round(read.seconds));
    }
  });

  if (failure.kind === "expired") return { status: 200, body: { state: "token_expired", projects: [] } };
  if (failure.kind === "unavailable") {
    return { status: 502, body: { error: "hackatime_unavailable" } };
  }

  const projects = request.projects.map((name, index) => {
    const daySeconds = Object.fromEntries(
      [...perProject[index]!].sort(([left], [right]) => left.localeCompare(right))
    );
    const seconds = Object.values(daySeconds).reduce((sum, value) => sum + value, 0);
    return { name, seconds, days: daySeconds, ai_seconds: null };
  });
  return { status: 200, body: { state: "ok", projects } };
}
