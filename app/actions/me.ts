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
import { SubmissionAccountingError } from "@/lib/submission-accounting";
import { buyItemInTx, lockUserPurchases, ShopError } from "@/lib/services/shop.service";

export type MeFormState = { error?: string; ok?: string } | undefined;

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

// The picker posts one field per checked box; the legacy single-select posted
// one plain string. Both land on the same key.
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

// Lapse attachments arrive either as one comma-joined hidden field (the
// picker) or as repeated fields. IDs are opaque to us; the shape is all we
// validate here, and only resolved IDs become review evidence.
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

async function createProjectData(formData: FormData) {
  const parsed = projectSchema.safeParse({
    title: formData.get("title"),
    description: optionalString(formData.get("description")),
    githubUrl: optionalString(formData.get("githubUrl")),
    demoUrl: optionalString(formData.get("demoUrl")),
    hackatimeProjects: formData.getAll("hackatimeProject"),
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

  await prisma.project.update({
    where: { id: existing.id },
    data: parsed.data,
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
  return { ok: `Journal saved · ${claimMessage(entry.capturedSeconds, entry.claimStatus)}` };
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

  const moved = existing.projectId !== project.id;

  await prisma.journalEntry.update({
    where: { id: existing.id },
    data: {
      projectId: project.id,
      title: parsed.data.title || fallbackJournalTitle(),
      content: parsed.data.content,
      imageUrls: parsed.data.imageUrls,
      lapseIds: parsed.data.lapseIds,
      ...(resolvedAll ? { lapseEvidence: evidence as unknown as Prisma.InputJsonValue } : {}),
      ...(moved ? { capturedSeconds: null } : {}),
    },
  });

  revalidatePath("/me/journal");
  revalidatePath("/me");
  return {
    ok: moved
      ? "Journal entry updated · project changed, so its claimed time was released to your original project."
      : "Journal entry updated.",
  };
}

export async function deleteJournalAction(formData: FormData): Promise<void> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(SIGNIN_URL);

  const journalId = String(formData.get("journalId") ?? "");
  if (!journalId) return;

  const existing = await prisma.journalEntry.findFirst({
    where: { id: journalId, userId: user.id },
    select: { id: true },
  });
  if (!existing) return;

  await prisma.journalEntry.delete({ where: { id: existing.id } });

  revalidatePath("/me/journal");
  revalidatePath("/me");
}

export type ShopFormState =
  | { error?: string; ok?: string; trackUrl?: string }
  | undefined;

// unique DB key referenced by existing orders, renaming it would orphan them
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
