"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserWithRole } from "@/lib/org";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { newRecipientToken } from "@/lib/recipient-token";
import type { Prisma } from "@/generated/prisma/client";
import { resolveLapseEvidence } from "@/lib/journal-lapse";
import {
  saveJournalWithTime,
  type JournalClaimStatus,
} from "@/lib/journal-time";
import { SubmissionAccountingError, lockSubmissionUser } from "@/lib/submission-accounting";
import { buyItemInTx, lockUserPurchases, ShopError } from "@/lib/services/shop.service";

export type MeFormState = {
  error?: string;
  ok?: string;
  /**
   * The new row's id. Clients key a remount on this: keying on the repeated
   * `ok` text leaves the form mounted with its old value and re-posts.
   */
  savedId?: string;
} | undefined;

const SIGNIN_URL = "/api/auth/signin?callbackUrl=/me";

function optionalString(value: FormDataEntryValue | null): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

// http(s) only: these render as clickable links
const httpUrl = z
  .string()
  .trim()
  .url("Enter a valid URL (start with https://)")
  .max(500, "URL is too long")
  .refine(
    (v) => v.startsWith("https://") || v.startsWith("http://"),
    "Only http(s) links are allowed"
  );

// One field per checked box; a single plain string is accepted too.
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
  hackatimeProjects: hackatimeProjectList,
  aiDeclaration: z
    .string()
    .trim()
    .max(1000, "AI declaration is too long (maximum 1000 characters)")
    .optional(),
  thumbnailUrl: httpUrl.optional(),
});

const imageUrlList = z
  .array(httpUrl)
  .max(4, "Attach at most 4 images")
  .default([]);

// One comma-joined hidden field from the picker, or repeated fields. IDs are
// opaque here; only resolved IDs become review evidence.
const selectedLapseIds = z
  .union([z.string(), z.array(z.string())])
  .nullish()
  .transform((v) => {
    if (v === null || v === undefined) return [] as string[];
    const raw = Array.isArray(v) ? v : v.split(",");
    return [...new Set(raw.map((id) => id.trim()).filter(Boolean))];
  })
  .refine((ids) => ids.length <= 8, "Attach at most 8 lapses")
  .refine(
    (ids) => ids.every((id) => id.length <= 64 && /^[A-Za-z0-9_-]+$/.test(id)),
    "Invalid Lapse selection.",
  );

const journalTitleFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const fallbackJournalTitle = () => `Devlog ${journalTitleFmt.format(new Date())}`;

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
  lapseIds: selectedLapseIds,
});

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
 */
async function assertHackatimeNamesUnclaimed(
  userId: string,
  names: string[],
  excludeProjectId?: string,
) {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return;
  const conflict = await prisma.project.findFirst({
    where: {
      userId,
      ...(excludeProjectId ? { id: { not: excludeProjectId } } : {}),
      hackatimeProjects: { hasSome: unique },
    },
    select: { title: true, hackatimeProjects: true },
  });
  if (!conflict) return;
  const shared = unique.filter((name) =>
    (conflict.hackatimeProjects as string[]).includes(name),
  );
  throw new SubmissionAccountingError(
    shared.length === 1
      ? `“${shared[0]}” is already linked to “${conflict.title}”. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice. Unlink it there first.`
      : `${shared.join(", ")} are already linked to “${conflict.title}”. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice. Unlink them there first.`,
  );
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

  await prisma.project.create({
    data: { userId: user.id, ...parsed.data },
  });

  revalidatePath("/me");
  return { ok: "Project added." };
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

  await prisma.project.update({
    where: { id: existing.id },
    // Omit hackatimeProjects when the picker never rendered, so a mid-load title
    // edit can't unlink them.
    data: parsed.hackatimeProjectsReady
      ? parsed.data
      : omitHackatimeProjects(parsed.data),
  });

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

  const existing = await prisma.project.findFirst({
    where: { id: projectId, userId: user.id },
    select: { id: true },
  });
  if (!existing) return { error: "Project not found." };

  const linked = await prisma.submission.findFirst({
    where: { projectId: existing.id },
    select: { id: true },
  });
  if (linked) {
    return {
      error:
        "This project has submissions and can't be deleted. Contact an organizer if it needs to be retracted.",
    };
  }

  // JournalEntry.project is onDelete: Cascade, so deleting the project would
  // silently destroy every entry attached to it — including the measured ones
  // that deleteJournalAction refuses to remove on their own. That protection
  // is only real if it also applies here, otherwise deleting the project is a
  // way around it and it rewrites the maker's own streak and raffle standing.
  const measured = await prisma.journalEntry.findFirst({
    where: { projectId: existing.id, capturedSeconds: { gt: 0 } },
    select: { id: true },
  });
  if (measured) {
    return {
      error:
        "This project has journal entries that claimed Hackatime time, so it can't be deleted — deleting it would return that time to the pool. Delete the unmeasured entries first, or edit them instead.",
    };
  }

  await prisma.project.delete({ where: { id: existing.id } });

  revalidatePath("/me");
  return { ok: "Project deleted." };
}

async function createJournalData(formData: FormData) {
  const parsed = journalSchema.safeParse({
    projectId: formData.get("projectId"),
    title: formData.get("title"),
    content: formData.get("content"),
    imageUrls: formData.getAll("imageUrls").filter((v) => typeof v === "string" && v.length > 0),
    lapseIds: formData.get("lapseIds") ?? formData.getAll("lapseIds"),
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
    select: { id: true },
  });
  if (!project) return { error: "Project not found." } as const;
  return {
    data: {
      projectId: project.id,
      title: parsed.data.title || fallbackJournalTitle(),
      content: parsed.data.content,
      entryDate: new Date(),
      imageUrls: parsed.data.imageUrls,
      lapseIds: parsed.data.lapseIds,
    },
  } as const;
}

function claimMessage(capturedSeconds: number | null, status: JournalClaimStatus): string {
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
      return "Hackatime couldn't be read, so nothing was claimed — your next entry picks it up.";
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

  const { evidence } = await resolveLapseEvidence(user.id, parsed.data.lapseIds);

  let entry;
  try {
    entry = await saveJournalWithTime(user.id, {
      ...parsed.data,
      lapseEvidence: evidence,
    });
  } catch (error) {
    return { error: error instanceof SubmissionAccountingError ? error.message : "Couldn't save your journal. Your time was not claimed; please retry." };
  }

  revalidatePath("/me/journal");
  revalidatePath("/me");
  return {
    ok: `Journal saved · ${claimMessage(entry.capturedSeconds, entry.claimStatus)}`,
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
    select: { id: true, projectId: true },
  });
  if (!existing) return { error: "Journal entry not found." };

  const parsed = journalSchema.safeParse({
    projectId: formData.get("projectId"),
    title: formData.get("title"),
    content: formData.get("content"),
    imageUrls: formData.getAll("imageUrls").filter((v) => typeof v === "string" && v.length > 0),
    lapseIds: formData.get("lapseIds") ?? formData.getAll("lapseIds"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid journal entry.",
    };
  }

  const project = await prisma.project.findFirst({
    where: { id: parsed.data.projectId, userId: user.id },
    select: { id: true },
  });
  if (!project) return { error: "Project not found." };

  const { evidence, resolvedAll } = await resolveLapseEvidence(user.id, parsed.data.lapseIds);

  // A capturedSeconds write is a claim-ledger change, so it takes the same user
  // lock; `moved` is re-derived from the locked row.
  const data = {
    projectId: project.id,
    title: parsed.data.title || fallbackJournalTitle(),
    content: parsed.data.content,
    imageUrls: parsed.data.imageUrls,
    lapseIds: parsed.data.lapseIds,
    ...(resolvedAll ? { lapseEvidence: evidence as unknown as Prisma.InputJsonValue } : {}),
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
        "This entry claimed Hackatime time, so it can't be deleted — deleting it would let that time be claimed again. Edit the entry instead.",
    };
  }

  await prisma.journalEntry.delete({ where: { id: existing.id } });

  revalidatePath("/me/journal");
  revalidatePath("/me");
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
            note: `Purchased from the Embassy shop for ${item.price} credits.`,
          },
          select: { id: true },
        });
        await tx.$executeRawUnsafe(
          `UPDATE "PassportOrder" SET "recipientToken" = $1, "recipientTokenHash" = $2 WHERE "id" = $3`,
          token.enc,
          token.hash,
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
        `Bought ${quantity} × ${item.name}`,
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
          ok: `${item.name} ordered — you spent ${total} credits.`,
          trackUrl: `/track/${result.passport.recipientToken}`,
        }
      : { ok: `${item.name} purchased — you spent ${total} credits.` };
  } catch (err) {
    if (err instanceof ShopError) return { error: err.message };
    if ((err as { code?: string } | null)?.code === "INSUFFICIENT_CREDITS") {
      return { error: "You don't have enough credits for this." };
    }
    return { error: "Something went wrong. Try again." };
  }
}
