import { AriApiError } from "@hackclub/ari";
import { getAriClient, isAriEnabled } from "@/lib/ari-client";
import { prisma } from "@/lib/prisma";
import { sendSubmissionToReview } from "@/lib/review";
import { isThesisEnabled } from "@/lib/thesis";

export type MoveAction = "move" | "moved" | "skip" | "failed";

export type MoveRow = { id: string; action: MoveAction; reason?: string };

export type MoveResult =
  | {
      ok: true;
      apply: boolean;
      rows: MoveRow[];
      counts: Record<string, number>;
    }
  | { ok: false; error: string };

type MoveOptions = { apply?: boolean; limit?: number; ids?: string[] };

// the send path already withdraws from ari, restarts in thesis and stamps reviewPlatform, which
// is what stops the ari sync from reporting on the row; this only picks rows and guards them
export async function moveAriPendingToThesis(
  options: MoveOptions = {},
): Promise<MoveResult> {
  const apply = options.apply === true;
  // without both clients the send path would clear the ari link without withdrawing there
  if (!isThesisEnabled() || !isAriEnabled()) {
    return {
      ok: false,
      error:
        "Both Thesis and Ari must be configured, or an Ari review could be left open.",
    };
  }

  const candidates = await prisma.submission.findMany({
    where: {
      status: "SUBMITTED",
      ariPhase: "review",
      ariSubmissionId: { not: null },
      OR: [{ reviewPlatform: null }, { reviewPlatform: "ari" }],
      ...(options.ids && options.ids.length > 0
        ? { id: { in: options.ids } }
        : {}),
    },
    select: {
      id: true,
      creditsAwarded: true,
      teamLeadSubmissionId: true,
      project: { select: { flaggedAt: true } },
    },
    orderBy: { createdAt: "asc" },
    ...(options.limit ? { take: options.limit } : {}),
  });

  const ari = getAriClient();
  const rows: MoveRow[] = [];
  for (const candidate of candidates) {
    const skipReason =
      candidate.creditsAwarded !== null
        ? "already_credited"
        : candidate.teamLeadSubmissionId
          ? "team_member"
          : candidate.project?.flaggedAt
            ? "flagged"
            : null;
    if (skipReason) {
      rows.push({ id: candidate.id, action: "skip", reason: skipReason });
      continue;
    }
    if (!apply) {
      rows.push({ id: candidate.id, action: "move" });
      continue;
    }
    rows.push(await moveOne(candidate.id, ari));
  }

  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.action] = (counts[row.action] ?? 0) + 1;
  return { ok: true, apply, rows, counts };
}

async function moveOne(
  id: string,
  ari: ReturnType<typeof getAriClient>,
): Promise<MoveRow> {
  try {
    // a reviewer may have decided since the database was last synced
    const live = await ari?.ships.status({ external_id: id });
    if (!live || live.phase !== "review") {
      return {
        id,
        action: "skip",
        reason: `ari_phase_${live?.phase ?? "unknown"}`,
      };
    }
  } catch (error) {
    if (
      error instanceof AriApiError &&
      (error.code === "not_found" || error.code === "not_queued")
    ) {
      return { id, action: "skip", reason: "gone_from_ari" };
    }
    return { id, action: "failed", reason: errorText(error) };
  }

  try {
    const sent = await sendSubmissionToReview(id);
    if (!sent.ok)
      return { id, action: "failed", reason: sent.error.slice(0, 200) };
    if (sent.journalReview)
      return { id, action: "skip", reason: "journal_review" };
    return { id, action: "moved" };
  } catch (error) {
    return { id, action: "failed", reason: errorText(error) };
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 200) : "unknown error";
}
