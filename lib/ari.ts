// Server-only: holds signing secrets.
import { Ari, AriApiError } from "@hackclub/ari";
import { prisma } from "@/lib/prisma";
import { resolvePublicImageUrl } from "@/lib/r2-public-url";
import { ARI_PENDING_PHASES } from "@/lib/ari-phases";
import { lapseLinksFromJournals } from "@/lib/lapse-links";
import { buildAriJournals, skippedSummary } from "@/lib/ari-journals";

// Re-exported for existing importers; declared in lib/lapse-links.ts to break a
// cycle with lib/unified.ts.
export { lapseLinksFromJournals } from "@/lib/lapse-links";

/**
 * How many journal rows to read per ship. Deliberately larger than the 200
 * Ari accepts: this bounds the query, `buildAriJournals` decides what is sent.
 * The gap absorbs entries that turn out to be unmeasurable or out of range, so
 * a maker with 200 good entries is not left with 150 because the newest 50
 * happened to have no measured duration.
 */
const ARI_JOURNAL_QUERY_WINDOW = 400;

function flagOn(value: string | undefined): boolean {
  return (value ?? "").trim().toLowerCase() === "true";
}

const isProduction = process.env.NODE_ENV === "production";

/** Ship phases a maker may still correct. Shared with the UI — see ari-phases.ts. */
const PENDING_PHASES = ARI_PENDING_PHASES;

export function isAriEnabled(): boolean {
  return (
    flagOn(process.env.FEATURE_ARI) &&
    Boolean(process.env.ARI_PROGRAM_ID) &&
    Boolean(process.env.ARI_SIGNING_SECRET) &&
    Boolean(process.env.ARI_WEBHOOK_SECRET)
  );
}

let cachedClient: Ari | null = null;

export function getAriClient(): Ari | null {
  if (!isAriEnabled()) return null;
  if (!cachedClient) {
    cachedClient = new Ari({
      programId: process.env.ARI_PROGRAM_ID!,
      signingSecret: process.env.ARI_SIGNING_SECRET!,
    });
  }
  return cachedClient;
}

export type AriSendResult =
  | {
      ok: true;
      ariId: string;
      /** True when this corrected a ship Ari already held, rather than creating one. */
      updated?: boolean;
      /** True when Ari matched on external_id and kept the ship it already had. */
      duplicate?: boolean;
    }
  | { ok: false; error: string };

const UPDATE_MESSAGE =
  "Project details updated from Embassy: repository, demo and image links.";

/** Only what a repository can prove. Sent whenever there is a repo URL. */
const ARI_EVIDENCE_BASE = ["commits"] as const;

/** Plus the maker's own write-ups, but only when some were actually sent. */
const ARI_EVIDENCE_WITH_JOURNALS = ["commits", "devlog"] as const;

/**
 * True when Ari rejected the payload over the `journals` array specifically.
 *
 * Our mapping is meant to make this unreachable: it guarantees a valid date, a
 * duration in range, non-blank text and at most 200 entries, so the SDK's own
 * pre-flight check should pass. A journals rejection therefore means Ari's
 * contract moved under us, which is exactly the case where we must not drop the
 * ship on the floor -- the repository, the demo and the Hackatime source are
 * still perfectly reviewable.
 */
function isJournalRejection(error: unknown): boolean {
  if (!(error instanceof AriApiError)) return false;
  if (error.status !== 422 && error.code !== "invalid_payload") return false;
  return typeof error.field === "string" && error.field.startsWith("journals");
}

/**
 * The text stored in `ariSendError`, which is what an admin reads and what the
 * maker is told is wrong. R10: it has to name something they can act on.
 */
function describeSendFailure(error: unknown): string {
  if (error instanceof AriApiError) {
    const where = typeof error.field === "string" && error.field !== "" ? ` (${error.field})` : "";
    const hint = isJournalRejection(error)
      ? " Ari rejected the journal entries; the rest of the ship is valid, so it is being sent without them."
      : "";
    return `Ari rejected this ship: ${error.code}${where} (HTTP ${error.status}).${hint}`.slice(0, 300);
  }
  return error instanceof Error ? error.message.slice(0, 300) : "Couldn't send to Ari.";
}

export async function sendSubmissionToAri(
  submissionId: string,
): Promise<AriSendResult> {
  const client = getAriClient();
  if (!client) return { ok: false, error: "Ari is not configured." };

  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      user: { select: { email: true, displayName: true, slackId: true, hackatimeUid: true } },
      project: {
        select: {
          title: true,
          description: true,
          githubUrl: true,
          demoUrl: true,
          hackatimeProjects: true,
          thumbnailUrl: true,
          aiDeclaration: true,
          flaggedAt: true,
          flaggedReason: true,
          // Ordered newest-first and windowed generously so the journal
          // mapping below can apply its own 200 cap to the *most recent*
          // entries. Taking the first 200 oldest here and then trimming would
          // silently drop a maker's most recent work. The window is a bound on
          // the query, not a cap on what is sent.
          journalEntries: {
            orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
            take: ARI_JOURNAL_QUERY_WINDOW,
            select: {
              id: true,
              userId: true,
              projectId: true,
              title: true,
              content: true,
              entryDate: true,
              capturedSeconds: true,
              lapseEvidence: true,
            },
          },
        },
      },
    },
  });
  if (!submission) return { ok: false, error: "Submission not found." };

  // Checked here, not just at the call site, so submit, retry and the hourly
  // cron all respect a hold. Not an error: the submission stays SUBMITTED and
  // undecided until the flag clears.
  if (submission.project?.flaggedAt) {
    return {
      ok: false,
      error: "Held for admin review — this project is flagged and has not been forwarded.",
    };
  }

  const isUpdate = Boolean(submission.ariSubmissionId);
  const decided =
    submission.ariPhase != null &&
    !PENDING_PHASES.has(submission.ariPhase);
  if (isUpdate && decided && submission.ariPhase !== "withdrawn" && submission.ariPhase !== "reverted") {
    return { ok: false, error: "Ari has already finished reviewing this project." };
  }
  if (submission.status !== "SUBMITTED" || submission.creditsAwarded !== null) {
    return { ok: false, error: "This submission is no longer pending." };
  }

  let update = isUpdate;
  if (isUpdate) {
    let gone = false;
    try {
      const live = await client.ships.status({ external_id: submission.id });
      if (live.phase === "withdrawn" || live.phase === "reverted") gone = true;
    } catch (e) {
      if (e instanceof AriApiError && (e.code === "not_found" || e.code === "not_queued")) gone = true;
    }
    if (gone) {
      await prisma.submission.updateMany({
        where: { id: submission.id, status: "SUBMITTED" },
        data: { ariSubmissionId: null, ariPhase: null, ariDecision: null, ariSendError: null, ariLastSyncAt: new Date() },
      });
      update = false;
    }
  }

  const owned = {
    id: submission.id,
    status: "SUBMITTED" as const,
    ...(update ? {} : { ariSubmissionId: null }),
  };

  const fail = async (error: string): Promise<AriSendResult> => {
    await prisma.submission.updateMany({
      where: owned,
      data: { ariSendError: error },
    });
    return { ok: false, error };
  };

  const { user, project } = submission;
  if (!user.email || !user.slackId) {
    return fail("Link your Slack account and email before submitting.");
  }
  if (!project?.githubUrl || !project?.demoUrl) {
    return fail("Add a code URL and demo URL before submitting.");
  }
  const thumbnailUrl = resolvePublicImageUrl(project.thumbnailUrl) ??
    (isProduction ? null : "https://avatars.githubusercontent.com/u/0?v=4");
  if (!thumbnailUrl) {
    return fail("Add a thumbnail image before submitting.");
  }
  if (!submission.hackatimeSourceUid || submission.hackatimeSourceProjects.length === 0 || !submission.hackatimeSourceStartDate) {
    return fail("An admin must verify this legacy submission's original Hackatime source before sending.");
  }

  const programHours =
    submission.hackatimeHours && submission.hackatimeHours > 0
      ? Math.min(1000, Math.round(submission.hackatimeHours * 10) / 10)
      : undefined;

  // The query is newest-first for the journal cap, but lapse links have always
  // been taken oldest-first and `lapseLinksFromJournals` keeps the first 50 it
  // finds. Reversing preserves that tiebreak so this change cannot quietly swap
  // which timelapses a reviewer is shown.
  const lapseLinks = lapseLinksFromJournals([...(project.journalEntries ?? [])].reverse());

  // Both scope halves are checked here rather than trusting the relation:
  // JournalEntry.userId is not constrained to Project.userId by the database.
  // Scoped on the submission's own foreign key rather than the project row, so
  // the check is against the id the ship was submitted under.
  const journalResult = buildAriJournals(project.journalEntries ?? [], {
    projectId: submission.projectId ?? "",
    userId: submission.userId,
  });
  const journalNote = skippedSummary(journalResult);

  const payload = {
    external_id: submission.id,
    title: submission.title,
    description: submission.description ?? project.description ?? submission.title,
    maker: {
      email: user.email,
      // Community handle, never `User.name` — Ari is a third-party reviewer and
      // `name` may hold a legal name. Email is already in this payload and is
      // the identifier the reviewer actually needs.
      name: user.displayName ?? user.email,
      slack_id: user.slackId,
      hackatime_id: submission.hackatimeSourceUid,
      ...(programHours !== undefined ? { program_hours: programHours } : {}),
    },
    repo_url: project.githubUrl,
    demo_url: project.demoUrl,
    thumbnail_url: thumbnailUrl,
    hackatime_projects: submission.hackatimeSourceProjects,
    // `devlog` is the kind Ari checks when a ship carries the maker's own
    // write-ups, which is exactly what `journals` is. It is added only when
    // journals actually went out: Ari drops evidence kinds it does not
    // recognise and counts only the accepted ones, so claiming `devlog` on a
    // ship with no journal entries would send a reviewer looking for evidence
    // that is not there. `elapsed` is deliberately not sent — it means
    // elapsed-time tracking, and Hackatime reaches Ari through
    // `hackatime_projects`, not through this list.
    evidence: journalResult.journals.length > 0 ? ARI_EVIDENCE_WITH_JOURNALS : ARI_EVIDENCE_BASE,
    ...(journalResult.journals.length > 0 ? { journals: journalResult.journals } : {}),
    shipped_at: submission.createdAt,
    meta: {
      ...(submission.noteForReviewer
        ? { note_for_reviewer: submission.noteForReviewer.slice(0, 500) }
        : {}),
      ...(project.aiDeclaration
        ? { ai_declaration: project.aiDeclaration.slice(0, 500) }
        : {}),
      ...(lapseLinks.length > 0 ? { lapse_links: lapseLinks } : {}),
      // R10: a gap a reviewer cannot see is a gap they cannot act on. If entries
      // were dropped, say which and why rather than letting a partial set read
      // as "this is everything the maker wrote".
      ...(journalNote ? { journals_note: journalNote } : {}),
    },
    ...(update ? { is_update: true, update_message: UPDATE_MESSAGE } : {}),
  };

  try {
    let result: Awaited<ReturnType<typeof client.ships.create>>;
    try {
      result = await client.ships.create(payload);
    } catch (e) {
      // Fail open on the journals alone, never on the ship. A journals rejection
      // means our mapping and Ari's contract disagree; the maker's repository,
      // demo, images and Hackatime source are untouched by that, and refusing the
      // whole ship over an enrichment we added is the maker paying for our bug.
      // One retry, without journals, and the reason travels with it. A non-journals
      // error is rethrown to the handler below, which records it.
      if (!isJournalRejection(e)) throw e;
      const { journals: _omitted, ...rest } = payload;
      void _omitted;
      result = await client.ships.create({
        ...rest,
        // `devlog` goes with them: claiming the evidence kind while omitting the
        // evidence is the exact mismatch that would send a reviewer hunting for
        // write-ups that are not on the ship.
        evidence: ARI_EVIDENCE_BASE,
        meta: {
          ...rest.meta,
          journals_note: [
            rest.meta.journals_note,
            `Journals were removed from this ship after Ari rejected them: ${describeSendFailure(e)}`,
          ]
            .filter((part): part is string => Boolean(part))
            .join(" "),
        },
      });
    }

    const created = await client.ships.status({ external_id: submission.id }).catch(() => null);
    await prisma.submission.updateMany({
      where: owned,
      data: {
        ariSubmissionId: result.id,
        ...(created ? { ariPhase: created.phase } : {}),
        ariLastSyncAt: new Date(),
        ariSendError: null,
      },
    });
    return { ok: true, ariId: result.id, updated: update, duplicate: result.status === "duplicate" };
  } catch (e) {
    if (e instanceof AriApiError && e.code === "already_queued") {
      try {
        const status = await client.ships.status({ external_id: submission.id });
        await prisma.submission.updateMany({
          where: owned,
          data: {
            ariSubmissionId: status.id,
            ariPhase: status.phase,
            ariLastSyncAt: new Date(),
            ariSendError: null,
          },
        });
        return { ok: true, ariId: status.id };
      } catch {
        return fail("Ari already has this project but its status couldn't be read.");
      }
    }
    return fail(describeSendFailure(e));
  }
}

export async function withdrawSubmissionFromAri(
  externalId: string,
): Promise<void> {
  const client = getAriClient();
  if (!client) return;
  try {
    await client.ships.withdraw(externalId);
  } catch (e) {
    if (e instanceof AriApiError && e.code === "not_queued") return;
    throw e;
  }
}
