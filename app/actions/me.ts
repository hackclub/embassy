"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { newRecipientToken, RECIPIENT_TOKEN_TTL_DAYS } from "@/lib/recipient-token";
import type { Prisma } from "@/generated/prisma/client";
import {
  saveJournalWithTime,
  type JournalClaimStatus,
} from "@/lib/journal-time";
import { httpUrlSchema } from "@/lib/http-url";
import { normalizeProjectTrack, PROJECT_TRACKS, type ProjectTrack } from "@/lib/project-track";
import { SubmissionAccountingError, lockSubmissionUser } from "@/lib/submission-accounting";
import { buyItemInTx, lockUserPurchases, ShopError } from "@/lib/services/shop.service";
import { LEADERBOARD_TAG } from "@/lib/services/streak-leaderboard.service";

export type MeFormState = {
  error?: string;
  ok?: string;
  savedId?: string;
} | undefined;

const SIGNIN_URL = "/api/auth/signin?callbackUrl=/me";

function optionalString(value: FormDataEntryValue | null): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const httpUrl = httpUrlSchema;

const hackatimeProjectList = z
  .union([z.string(), z.array(z.string())])
  .nullish()
  .transform((v) => {
    const raw = v == null ? [] : Array.isArray(v) ? v : [v];
    return [...new Set(raw.map((n) => n.trim()).filter(Boolean))];
  })
  .refine((names) => names.length <= 10, "Link at most 10 Hackatime projects")
  .refine(
    (names) => names.every((n) => n.length <= 120),
    "Hackatime project name is too long",
  );

const projectSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Enter a title (at least 2 characters)")
    .max(80, "Title is too long (maximum 80 characters)"),
  description: z
    .string()
    .trim()
    .max(1000, "Description is too long (maximum 1000 characters)")
    .optional(),
  githubUrl: httpUrl.optional(),
  demoUrl: httpUrl.optional(),
  track: z.enum(["software", "hardware"]).default("software"),
  hackatimeProjects: hackatimeProjectList,
  aiDeclaration: z
    .string()
    .trim()
    .max(1000, "AI declaration is too long (maximum 1000 characters)")
    .optional(),
  thumbnailUrl: httpUrl.optional(),
}).superRefine((data, ctx) => {
  if (data.track === "hardware" && !data.githubUrl?.trim()) {
    ctx.addIssue({
      code: "custom",
      message: "A repository URL is required for hardware projects too.",
      path: ["githubUrl"],
    });
  }
});

const imageUrlList = z
  .array(httpUrl)
  .max(4, "Attach at most 4 images")
  .default([]);

const journalSchema = z.object({
  projectId: z.string().min(1, "Choose a project"),
  title: z
    .string()
    .trim()
    .max(120, "Title is too long (maximum 120 characters)")
    .optional()
    .default(""),
  content: z
    .string()
    .trim()
    .min(10, "Write at least 10 characters")
    .max(5000, "Entry is too long (maximum 5000 characters)"),
  imageUrls: imageUrlList.optional().default([]),
});

const journalTitleFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

function fallbackJournalTitle() {
  return `Devlog ${journalTitleFmt.format(new Date())}`;
}

/**
 * Unchecked checkboxes submit nothing, so `getAll` is `[]` both when the maker
 * deselected everything and when the picker never rendered.
 * `hackatimeProjectsReady` disambiguates: until then, empty means unknown.
 */
function readHackatimeProjects(
  formData: FormData,
): { value: string[]; ready: boolean } {
  const ready = formData.get("hackatimeProjectsReady") === "1";
  return { value: formData.getAll("hackatimeProject") as string[], ready };
}

/**
 * Rejects Hackatime names linked to another of the maker's projects: totals are
 * cumulative per name, so a name backing two projects counts twice, and
 * capturedSeconds is the only input to the leaderboard and raffle tickets.
 *
 * Comparison is case-insensitive (Hackatime treats `GitPurge` and `gitpurge`
 * as the same project): `GitPurge` on one project and `gitpurge` on another
 * would otherwise pass as different claims and double-count one project's
 * time. The stored spelling is preserved — only the comparison folds case.
 *
 * The friendly pre-check below is a UX affordance only. The rule itself is
 * enforced by a unique constraint on ProjectHackatimeClaim(userId, name): this
 * function used to be the *only* enforcement, as a findFirst followed by a
 * separate create with no transaction, so two concurrent creates both saw a
 * clean slate and both persisted the same name. See `claimHackatimeNames`.
 */
async function assertHackatimeNamesUnclaimed(
  userId: string,
  names: string[],
  excludeProjectId?: string,
) {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return;
  // Case-insensitive: Hackatime treats `GitPurge` and `gitpurge` as one
  // project, so `GitPurge` here must collide with `gitpurge` there. The
  // stored spelling is preserved; only the comparison folds case. Scanned in
  // code rather than by index because Postgres array operators are
  // case-sensitive and a per-user project list is small.
  const siblings = await prisma.project.findMany({
    where: {
      userId,
      ...(excludeProjectId ? { id: { not: excludeProjectId } } : {}),
      hackatimeProjects: { isEmpty: false },
    },
    select: { title: true, hackatimeProjects: true },
  });
  for (const sib of siblings) {
    const existing = sib.hackatimeProjects as string[];
    const hit = unique.find((n) =>
      existing.some((e) => e.toLowerCase() === n.toLowerCase()),
    );
    if (!hit) continue;
    const stored = existing.find((e) => e.toLowerCase() === hit.toLowerCase());
    throw new SubmissionAccountingError(
      `“${hit}” is already linked to “${sib.title}”${stored && stored !== hit ? ` as “${stored}”` : ""}. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice. Unlink it there first.`,
    );
  }
}

/**
 * Take the DB-level claims for `names`, inside the caller's transaction.
 *
 * Mirrors the pg_advisory_xact_lock pattern in lib/submission-accounting.ts:
 * serialise the decision, then rely on the unique index as the backstop that
 * holds even if this code path is bypassed or two transactions interleave after
 * the lock. Both are needed -- the lock gives a clean error message, the index
 * gives the guarantee.
 *
 * Written as raw SQL against the ProjectHackatimeClaim table rather than
 * through the generated client so it does not depend on `prisma generate`
 * having been re-run in this environment; the schema and the migration carry
 * the model, and the unique index does the enforcement either way.
 */
async function claimHackatimeNames(
  tx: Prisma.TransactionClient,
  userId: string,
  projectId: string,
  names: string[],
) {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return;
  // Lock on the folded name so `GitPurge` and `gitpurge` serialise together,
  // and store one row per spelling-variant-safe key: the claim row keeps the
  // maker's spelling, but the lock and the conflict query fold case.
  for (const name of unique) {
    const key = JSON.stringify([userId, name.toLowerCase()]);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;
  }
  // Case-insensitive backstop inside the transaction: catches a differently-
  // cased claim the unique index (case-sensitive) would miss.
  const clash = await tx.$queryRaw<{ name: string; title: string }[]>`
    SELECT c."name", p."title"
      FROM "ProjectHackatimeClaim" c
      JOIN "Project" p ON p."id" = c."projectId"
     WHERE c."userId" = ${userId}
       AND c."projectId" <> ${projectId}
       AND lower(c."name") = ANY(${unique.map((n) => n.toLowerCase())}::text[])
     LIMIT 1
  `;
  if (clash[0]) {
    throw new SubmissionAccountingError(
      `“${clash[0].name}” is already linked to “${clash[0].title}”. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice. Unlink it there first.`,
    );
  }
  try {
    await tx.$executeRaw`
      INSERT INTO "ProjectHackatimeClaim" ("id", "userId", "projectId", "name", "createdAt")
      SELECT md5(random()::text || clock_timestamp()::text), ${userId}, ${projectId}, unnest(${unique}::text[]), CURRENT_TIMESTAMP
    `;
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Lost the race, or the pre-check was stale. Name the offender so the maker
    // knows which link to move rather than just being told it failed.
    const taken = await tx.$queryRaw<{ name: string; title: string }[]>`
      SELECT c."name", p."title"
        FROM "ProjectHackatimeClaim" c
        JOIN "Project" p ON p."id" = c."projectId"
       WHERE c."userId" = ${userId}
         AND (c."name" = ANY(${unique}::text[]) OR lower(c."name") = ANY(${unique.map((n) => n.toLowerCase())}::text[]))
         AND c."projectId" <> ${projectId}
       LIMIT 1
    `;
    const hit = taken[0];
    throw new SubmissionAccountingError(
      hit
        ? `“${hit.name}” is already linked to “${hit.title}”. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice. Unlink it there first.`
        : "One of those Hackatime projects was just linked to another of your projects. Try again.",
    );
  }
}

/** Release a project's claims so those Hackatime names become reusable. */
async function releaseHackatimeNames(
  tx: Prisma.TransactionClient,
  userId: string,
  projectId: string,
) {
  await tx.$executeRaw`
    DELETE FROM "ProjectHackatimeClaim" WHERE "projectId" = ${projectId} AND "userId" = ${userId}
  `;
}

/** Postgres unique_violation. */
function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  // 23505: raw Postgres. P2002: the Prisma client, if a future refactor routes
  // this through the generated model instead.
  return code === "23505" || code === "P2002";
}

/** Same shape minus the Hackatime field, for updates where it must not change. */
function omitHackatimeProjects<T extends { hackatimeProjects: string[] }>(
  data: T,
): Omit<T, "hackatimeProjects"> {
  const rest: Partial<T> = { ...data };
  delete rest.hackatimeProjects;
  return rest as Omit<T, "hackatimeProjects">;
}

async function createProjectData(formData: FormData) {
  const hackatime = readHackatimeProjects(formData);
  const parsed = projectSchema.safeParse({
    title: formData.get("title"),
    description: optionalString(formData.get("description")),
    githubUrl: optionalString(formData.get("githubUrl")),
    demoUrl: optionalString(formData.get("demoUrl")),
    track: normalizeProjectTrack(formData.get("track")),
    hackatimeProjects: hackatime.value,
    aiDeclaration: optionalString(formData.get("aiDeclaration")),
    thumbnailUrl: optionalString(formData.get("thumbnailUrl")),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid project details.",
    } as const;
  }
  return {
    data: {
      title: parsed.data.title,
      description: parsed.data.description ?? null,
      githubUrl: parsed.data.githubUrl ?? null,
      demoUrl: parsed.data.demoUrl ?? null,
      hackatimeProjects: parsed.data.hackatimeProjects,
      aiDeclaration: parsed.data.aiDeclaration ?? null,
      thumbnailUrl: parsed.data.thumbnailUrl ?? null,
      track: parsed.data.track,
    },
    // False while the picker is loading; the caller keeps the existing selection.
    hackatimeProjectsReady: hackatime.ready,
  } as const;
}

export async function createProjectAction(
  _prev: MeFormState,
  formData: FormData,
): Promise<MeFormState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(SIGNIN_URL);

  const parsed = await createProjectData(formData);
  if ("error" in parsed) return { error: parsed.error };

  try {
    await assertHackatimeNamesUnclaimed(user.id, parsed.data.hackatimeProjects);
  } catch (error) {
    return {
      error:
        error instanceof SubmissionAccountingError
          ? error.message
          : "Couldn't check that Hackatime project.",
    };
  }

  let newId = "";
  try {
    await prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: { userId: user.id, ...parsed.data },
        select: { id: true },
      });
      newId = project.id;
      await claimHackatimeNames(tx, user.id, project.id, parsed.data.hackatimeProjects);
    });
  } catch (error) {
    if (error instanceof SubmissionAccountingError) return { error: error.message };
    // The unique index is the real enforcement; report it the same way.
    if (isUniqueViolation(error)) {
      return {
        error:
          "One of those Hackatime projects was just linked to another of your projects. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice.",
      };
    }
    throw error;
  }

  revalidatePath("/me");
  return { ok: "Project added.", savedId: newId };
}

export async function updateProjectAction(
  _prev: MeFormState,
  formData: FormData,
): Promise<MeFormState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(SIGNIN_URL);

  const projectId = String(formData.get("projectId") ?? "");
  if (!projectId) return { error: "Missing project." };

  const existing = await prisma.project.findFirst({
    where: { id: projectId, userId: user.id },
    select: { id: true },
  });
  if (!existing) return { error: "Project not found." };

  const parsed = await createProjectData(formData);
  if ("error" in parsed) return { error: parsed.error };

  // Only on a changed selection, so re-saving a title can't fail on a stale link.
  if (parsed.hackatimeProjectsReady) {
    try {
      await assertHackatimeNamesUnclaimed(
        user.id,
        parsed.data.hackatimeProjects,
        existing.id,
      );
    } catch (error) {
      return {
        error:
          error instanceof SubmissionAccountingError
            ? error.message
            : "Couldn't check that Hackatime project.",
      };
    }
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.project.update({
        where: { id: existing.id },
        // Omit hackatimeProjects when the picker never rendered, so a mid-load
        // title edit can't unlink them.
        data: parsed.hackatimeProjectsReady
          ? parsed.data
          : omitHackatimeProjects(parsed.data),
      });
      if (parsed.hackatimeProjectsReady) {
        // Re-derive this project's claims inside the same transaction as the
        // write. Releasing first keeps the old names free for reuse, and the
        // unique index rejects any name another project already holds.
        await releaseHackatimeNames(tx, user.id, existing.id);
        await claimHackatimeNames(
          tx,
          user.id,
          existing.id,
          parsed.data.hackatimeProjects,
        );
      }
    });
  } catch (error) {
    if (error instanceof SubmissionAccountingError) return { error: error.message };
    if (isUniqueViolation(error)) {
      return {
        error:
          "One of those Hackatime projects is already linked to another of your projects. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice.",
      };
    }
    throw error;
  }

  revalidatePath("/me");
  return { ok: "Project updated." };
}

export async function deleteProjectAction(
  formData: FormData,
): Promise<MeFormState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(SIGNIN_URL);

  const projectId = String(formData.get("projectId") ?? "");
  if (!projectId) return { error: "Missing project." };

  const result = await prisma.$transaction(async (tx) => {
    await lockSubmissionUser(tx, user.id);

    const existing = await tx.project.findFirst({
      where: { id: projectId, userId: user.id },
      select: { id: true },
    });
    if (!existing) return { error: "Project not found." } as const;

    const linked = await tx.submission.findFirst({
      where: { projectId: existing.id },
      select: { id: true },
    });
    if (linked) {
      return {
        error:
          "This project has submissions and can't be deleted. Contact an organizer if it needs to be retracted.",
      } as const;
    }

    // JournalEntry.project is onDelete: Cascade, so deleting the project would
    // silently destroy every entry attached to it, including the measured ones
    // that deleteJournalAction refuses to remove on their own. That protection
    // is only real if it also applies here, otherwise deleting the project is a
    // way around it and it rewrites the maker's own streak and raffle standing.
    const measured = await tx.journalEntry.findFirst({
      where: { projectId: existing.id, capturedSeconds: { gt: 0 } },
      select: { id: true },
    });
    if (measured) {
      return {
        error:
          "This project has journal entries that claimed Hackatime time, so it can't be deleted. Deleting it would return that time to the pool. Delete the unmeasured entries first, or edit them instead.",
      } as const;
    }

    await tx.project.delete({ where: { id: existing.id } });

    return { ok: "Project deleted." } as const;
  });

  revalidatePath("/me");
  return result;
}

async function createJournalData(formData: FormData) {
  const parsed = journalSchema.safeParse({
    projectId: formData.get("projectId"),
    title: formData.get("title"),
    content: formData.get("content"),
    imageUrls: formData.getAll("imageUrls").filter((v) => typeof v === "string" && v.length > 0),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid journal entry.",
    } as const;
  }
  const project = await prisma.project.findFirst({
    where: {
      id: parsed.data.projectId,
      userId: (await getCurrentUserWithRole())?.id,
    },
    select: {
      id: true,
      submissions: {
        where: { status: "ACCEPTED" },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!project) return { error: "Project not found." } as const;
  if (project.submissions.length > 0) {
    return {
      error:
        "This project has been approved, so its build log is closed. The entries you already wrote are the final record.",
    } as const;
  }
  return {
    data: {
      projectId: project.id,
      title: parsed.data.title || fallbackJournalTitle(),
      content: parsed.data.content,
      entryDate: new Date(),
      imageUrls: parsed.data.imageUrls,
    },
  } as const;
}

function claimMessage(
  capturedSeconds: number | null,
  status: JournalClaimStatus,
  missingProjects: string[] = [],
): string {
  switch (status) {
    case "claimed": {
      const minutes = Math.floor((capturedSeconds ?? 0) / 60);
      return minutes > 0
        ? `${minutes} ${minutes === 1 ? "minute" : "minutes"} claimed from Hackatime.`
        : "under a minute claimed from Hackatime.";
    }
    case "nothing-new":
      return "no new tracked time to claim.";
    case "no-project":
      return "link a Hackatime project to start claiming tracked time.";
    case "unlinked":
      return "link Hackatime to start claiming tracked time.";
    case "unavailable":
      return "Hackatime couldn't be read, so nothing was claimed. Your next entry picks it up.";
    case "expired":
      return "your Hackatime link has expired, so nothing was claimed. Re-link Hackatime, then your next entry picks it up.";
    case "unknown-projects":
      return `${missingProjects.join(", ")} isn't on your Hackatime account, so nothing was claimed. Fix the linked name, then your next entry picks it up.`;
    case "archived-projects":
      return `${missingProjects.join(", ")} is archived on your Hackatime account, so nothing was claimed. Unarchive it in Hackatime, then your next entry picks it up.`;
  }
}

export async function createJournalAction(
  _prev: MeFormState,
  formData: FormData,
): Promise<MeFormState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(SIGNIN_URL);

  const journalQuota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.journal);
  if (!journalQuota.allowed) return { error: "Too many attempts. Try again later." };

  const parsed = await createJournalData(formData);
  if ("error" in parsed) return { error: parsed.error };

  let entry;
  try {
    entry = await saveJournalWithTime(user.id, parsed.data);
  } catch (error) {
    return { error: error instanceof SubmissionAccountingError ? error.message : "Couldn't save your journal. Your time was not claimed; please retry." };
  }

  revalidatePath("/me/journal");
  revalidatePath("/me");
  // The cached leaderboard reads the same journal rows this write just changed.
  // expire: 0 rather than a stale-while-revalidate window: the maker who
  // logged the time is the one reloading, and a streak that reads stale is
  // worse than one that costs a recompute.
  revalidateTag(LEADERBOARD_TAG, { expire: 0 });
  return {
    ok: `Journal saved · ${claimMessage(entry.capturedSeconds, entry.claimStatus, entry.missingProjects)}`,
    savedId: entry.id,
  };
}

export async function updateJournalAction(
  _prev: MeFormState,
  formData: FormData,
): Promise<MeFormState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(SIGNIN_URL);

  const journalQuota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.journal);
  if (!journalQuota.allowed) return { error: "Too many attempts. Try again later." };

  const journalId = String(formData.get("journalId") ?? "");
  if (!journalId) return { error: "Missing journal entry." };

  const existing = await prisma.journalEntry.findFirst({
    where: { id: journalId, userId: user.id },
    select: { id: true, projectId: true, capturedSeconds: true },
  });
  if (!existing) return { error: "Journal entry not found." };

  const parsed = journalSchema.safeParse({
    projectId: formData.get("projectId"),
    title: formData.get("title"),
    content: formData.get("content"),
    imageUrls: formData.getAll("imageUrls").filter((v) => typeof v === "string" && v.length > 0),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid journal entry.",
    };
  }

  // Moving a measured entry would strand its seconds: the source project loses
  // the claim and nothing claims them again, so the time vanishes from both.
  // Same reasoning as the delete guard, so it is refused rather than recomputed.
  if (
    existing.capturedSeconds !== null &&
    existing.capturedSeconds > 0 &&
    existing.projectId !== parsed.data.projectId
  ) {
    return {
      error:
        "This entry claimed Hackatime time, so it can't be moved to another project. Write a new entry there instead.",
    };
  }

  const project = await prisma.project.findFirst({
    where: { id: parsed.data.projectId, userId: user.id },
    select: {
      id: true,
      submissions: {
        where: { status: "ACCEPTED" },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!project) return { error: "Project not found." };
  if (project.submissions.length > 0) {
    return {
      error:
        "This project has been approved, so its build log is closed. Edits would rewrite the hours the project was credited.",
    };
  }

  // A capturedSeconds write is a claim-ledger change, so it takes the same user
  // lock; `moved` is re-derived from the locked row.
  const data = {
    projectId: project.id,
    title: parsed.data.title || fallbackJournalTitle(),
    content: parsed.data.content,
    imageUrls: parsed.data.imageUrls,
  };

  let moved = false;
  try {
    moved = await prisma.$transaction(async (tx) => {
      await lockSubmissionUser(tx, user.id);
      const locked = await tx.journalEntry.findFirst({
        where: { id: existing.id, userId: user.id },
        select: { id: true, projectId: true },
      });
      if (!locked) throw new SubmissionAccountingError("Journal entry not found.");
      const wasMoved = locked.projectId !== project.id;
      await tx.journalEntry.update({
        where: { id: locked.id },
        data: { ...data, ...(wasMoved ? { capturedSeconds: null } : {}) },
      });
      return wasMoved;
    });
  } catch (error) {
    return {
      error:
        error instanceof SubmissionAccountingError
          ? error.message
          : "Couldn't update that journal entry. Try again.",
    };
  }

  revalidatePath("/me/journal");
  revalidatePath("/me");
  revalidateTag(LEADERBOARD_TAG, { expire: 0 });
  return {
    ok: moved
      ? "Journal entry updated · project changed, so its claimed time was released to your original project."
      : "Journal entry updated.",
  };
}

export async function deleteJournalAction(
  formData: FormData,
): Promise<{ error?: string; ok?: string }> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(SIGNIN_URL);

  const journalId = String(formData.get("journalId") ?? "");
  if (!journalId) return { ok: "Deleted." };

  // The claim ledger is derived from live rows, so deleting a measured entry
  // would return its seconds to the pool. No unclaim affordance.
  const existing = await prisma.journalEntry.findFirst({
    where: { id: journalId, userId: user.id },
    select: { id: true, capturedSeconds: true },
  });
  if (!existing) return { ok: "Deleted." };

  if (existing.capturedSeconds !== null && existing.capturedSeconds > 0) {
    return {
      error:
        "This entry claimed Hackatime time, so it can't be deleted. Deleting it would let that time be claimed again. Edit the entry instead.",
    };
  }

  await prisma.journalEntry.delete({ where: { id: existing.id } });

  revalidatePath("/me/journal");
  revalidatePath("/me");
  revalidateTag(LEADERBOARD_TAG, { expire: 0 });
  return { ok: "Journal entry deleted." };
}

export type ShopFormState =
  | { error?: string; ok?: string; trackUrl?: string }
  | undefined;

// Unique DB key referenced by existing orders; renaming it would orphan them.
const SHOP_ORG_SLUG = "whoami-shop";

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function ensureShopOrg(
  tx: Tx,
): Promise<{ orgId: string; yswsId: string }> {
  const org = await tx.org.upsert({
    where: { slug: SHOP_ORG_SLUG },
    create: { name: "Embassy shop", slug: SHOP_ORG_SLUG },
    update: {},
  });
  const ysws = await tx.ySWS.upsert({
    where: { slug: SHOP_ORG_SLUG },
    create: {
      name: "Embassy shop",
      slug: SHOP_ORG_SLUG,
      isActive: true,
      orgId: org.id,
    },
    update: { isActive: true },
  });
  return { orgId: org.id, yswsId: ysws.id };
}

const PASSPORT_CATEGORY = "passport";

export async function buyShopItemAction(
  _prev: ShopFormState,
  formData: FormData,
): Promise<ShopFormState> {
  const rawItemId = formData.get("itemId");
  if (typeof rawItemId !== "string" || !rawItemId) {
    return { error: "Missing item." };
  }
  const rawQuantity = formData.get("quantity");
  const quantity =
    typeof rawQuantity === "string" && /^\d+$/.test(rawQuantity)
      ? Number(rawQuantity)
      : 1;

  const rawNote = formData.get("note");
  const note =
    typeof rawNote === "string" ? rawNote.trim().slice(0, 500) || undefined : undefined;

  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me/shop");

  const buyQuota = await rateLimitIdentifier(`user:${user.id}`, RATE_LIMITS.shopBuy);
  if (!buyQuota.allowed) return { error: "Too many attempts. Try again later." };

  const item = await prisma.shopItem.findUnique({
    where: { id: rawItemId },
  });
  if (!item || !item.isActive) {
    return { error: "That item isn't available right now." };
  }

  const isPassport = item.category === PASSPORT_CATEGORY;

  if (isPassport && quantity !== 1) {
    return { error: "You can only buy one passport at a time." };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      let passport: {
        orderId: string;
        recipientToken: string;
      } | null = null;

      if (isPassport) {
        // lock first so the next check can't be raced
        await lockUserPurchases(tx, user.id);
        const activeOrderCount = await tx.passportOrder.count({
          where: {
            recipientUserId: user.id,
            currentState: { notIn: ["DELIVERED", "CANCELLED", "ERROR"] },
          },
        });
        if (activeOrderCount > 0) {
          throw new ShopError(
            "passport_in_flight",
            "You already have a passport on the way.",
          );
        }

        const { orgId, yswsId } = await ensureShopOrg(tx);

        const token = await newRecipientToken();
        const order = await tx.passportOrder.create({
          data: {
            orgId,
            yswsId,
            totalQuantity: 1,
            currentState: "RECIPIENT_DETAILS_RECEIVED",
            status: "PENDING",
            createdFrom: "shop",
            createdByUserId: user.id,
            recipientUserId: user.id,
            recipientName: user.name ?? user.email ?? "Embassy user",
            recipientEmail: user.email ?? "",
            recipients: {
              create: {
                email: user.email ?? "",
                name: user.name ?? "",
                userId: user.id,
              },
            },
            note: note
              ? `Purchased from the Embassy shop for ${item.price} credits. Note: ${note}`
              : `Purchased from the Embassy shop for ${item.price} credits.`,
          },
          select: { id: true },
        });
        // Hand-rolled rather than storeRecipientToken() because that helper writes
        // through the global prisma client: calling it inside this transaction
        // would run the UPDATE on a second connection, where the order row
        // created above is still uncommitted and therefore invisible: the write
        // would silently match zero rows. What that helper must not lose is the
        // expiry: this statement used to omit recipientTokenExpiresAt, and a NULL
        // expiry reads as valid forever in findOrderIdByRecipientToken, so a shop
        // purchase minted a permanent bearer credential for a minor's /recipient
        // link. Mirrors storeRecipientToken(); keep the two in step.
        await tx.$executeRawUnsafe(
          `UPDATE "PassportOrder" SET "recipientToken" = $1, "recipientTokenHash" = $2, "recipientTokenExpiresAt" = $3 WHERE "id" = $4`,
          token.enc,
          token.hash,
          new Date(Date.now() + RECIPIENT_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
          order.id,
        );
        await tx.orderEvent.create({
          data: {
            orderId: order.id,
            eventType: "ORDER_CREATED",
            status: "PENDING",
            newState: "RECIPIENT_DETAILS_RECEIVED",
            actor: user.id,
            actorType: "RECIPIENT",
            description: `${item.name} purchased from the Embassy shop`,
          },
        });
        passport = { orderId: order.id, recipientToken: token.raw };
      }

      const shop = await buyItemInTx(
        tx,
        user.id,
        item.id,
        quantity,
        note
          ? `Bought ${quantity} × ${item.name}. Note: ${note}`
          : `Bought ${quantity} × ${item.name}`,
      );

      // Links the passport to the paid shop order so a refund can cancel it.
      if (passport) {
        await tx.passportOrder.update({
          where: { id: passport.orderId },
          data: { shopOrderId: shop.orderId },
        });
      }

      return {
        passport,
        shopOrderId: shop.orderId,
      };
    });

    revalidatePath("/me/shop");
    revalidatePath("/me");

    const total = item.price * quantity;
    return result.passport
      ? {
          ok: `${item.name} ordered. You spent ${total} credits.`,
          trackUrl: `/track/${result.passport.recipientToken}`,
        }
      : { ok: `${item.name} purchased. You spent ${total} credits.` };
  } catch (err) {
    if (err instanceof ShopError) return { error: err.message };
    if ((err as { code?: string } | null)?.code === "INSUFFICIENT_CREDITS") {
      return { error: "You don't have enough credits for this." };
    }
    return { error: "Something went wrong. Try again." };
  }
}
