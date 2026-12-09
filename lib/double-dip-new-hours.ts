import { getLinkedAccount, readTrackedTime } from "@/lib/hackatime";
import { isBypassUser } from "@/lib/bypass";
import type { DoubleDipMatch } from "@/lib/double-dip";

export const minNewHoursSinceDoubleDip = 4;

const secondsPerDay = 86_400;

export type NewHoursSince =
  | { ok: true; hours: number }
  | { ok: false; reason: "no_basis" | "no_source" | "unavailable" };

export type DoubleDipVerdict =
  | { allowed: true; newHours: number; since: string; justification: string }
  | { allowed: false; error: string };

export function latestApprovedAt(matches: DoubleDipMatch[]): number | null {
  const stamps = matches.map((match) => match.approvedAt);
  if (stamps.length === 0) return null;
  if (stamps.some((stamp) => stamp == null || !Number.isFinite(stamp))) return null;
  return Math.max(...(stamps as number[]));
}

// hackatime filters by whole days, so counting starts the day after the other
// approval; time tracked later that same day is not credited
export function trackingStartDay(approvedAtSeconds: number): string {
  const nextDay = (Math.floor(approvedAtSeconds / secondsPerDay) + 1) * secondsPerDay;
  return new Date(nextDay * 1000).toISOString().slice(0, 10);
}

export async function newHoursSinceDoubleDip(
  submission: { userId: string; hackatimeSourceProjects: string[] },
  approvedAtSeconds: number | null,
): Promise<NewHoursSince> {
  if (approvedAtSeconds == null || !Number.isFinite(approvedAtSeconds)) {
    return { ok: false, reason: "no_basis" };
  }
  const projects = submission.hackatimeSourceProjects.filter(Boolean);
  if (projects.length === 0) return { ok: false, reason: "no_source" };
  if (isBypassUser(submission.userId) && process.env.ADMIN_BYPASS_HOURS) {
    const bypassHours = Number(process.env.ADMIN_BYPASS_HOURS);
    return Number.isFinite(bypassHours)
      ? { ok: true, hours: bypassHours }
      : { ok: false, reason: "unavailable" };
  }
  try {
    const linked = await getLinkedAccount(submission.userId);
    if (!linked) return { ok: false, reason: "unavailable" };
    const read = await readTrackedTime(
      linked.accessToken,
      projects,
      trackingStartDay(approvedAtSeconds),
    );
    if (read.kind !== "ok") return { ok: false, reason: "unavailable" };
    let totalSeconds = 0;
    for (const seconds of read.seconds.values()) totalSeconds += seconds;
    return { ok: true, hours: Math.round((totalSeconds / 3600) * 100) / 100 };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

function formatHours(hours: number): string {
  return String(Math.round(hours * 10) / 10);
}

export async function judgeDoubleDip(
  submission: { userId: string; hackatimeSourceProjects: string[] },
  matches: DoubleDipMatch[],
): Promise<DoubleDipVerdict> {
  const [first] = matches;
  const ysws = first?.ysws ?? "another YSWS";
  const rule =
    `A project already submitted to another YSWS needs at least ` +
    `${minNewHoursSinceDoubleDip} hours of new tracked Hackatime time since that submission.`;
  const approvedAt = latestApprovedAt(matches);
  const newHours = await newHoursSinceDoubleDip(submission, approvedAt);
  if (!newHours.ok || approvedAt == null) {
    const why =
      !newHours.ok && newHours.reason === "unavailable"
        ? "The new tracked time could not be read from Hackatime."
        : "The earlier submission has no approval date to count new time from.";
    return { allowed: false, error: `${rule} ${why}` };
  }
  const since = new Date(approvedAt * 1000).toISOString().slice(0, 10);
  if (newHours.hours < minNewHoursSinceDoubleDip) {
    return {
      allowed: false,
      error: `${rule} Only ${formatHours(newHours.hours)} new hours were tracked since ${since}.`,
    };
  }
  return {
    allowed: true,
    newHours: newHours.hours,
    since,
    justification:
      `Update to earlier ${ysws} project: ${formatHours(newHours.hours)}h new tracked time ` +
      `since ${since}. Hours are capped at the new tracked time.`,
  };
}
