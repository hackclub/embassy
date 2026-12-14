"use server";

import { createLogger } from "@/lib/logger";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isUniqueViolation } from "@/lib/db-retry";
import { getCurrentUserWithRole } from "@/lib/org";
import { isProjectOwner } from "@/lib/membership";
import { findRepoConflictMessage } from "@/lib/repoConflict";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";
import { expireExplore } from "@/lib/exploreCache";
import {
  newRecipientToken,
  RECIPIENT_TOKEN_TTL_DAYS,
} from "@/lib/recipient-token";
import type { Prisma } from "@/generated/prisma/client";
import { httpUrlSchema } from "@/lib/http-url";
import { isGithubJournalUrl, journalUrlHint } from "@/lib/journal-url";
import {
  normalizeProjectTrack,
  PROJECT_TRACKS,
  type ProjectTrack,
} from "@/lib/project-track";
import {
  SubmissionAccountingError,
  lockSubmissionUser,
} from "@/lib/submission-accounting";
import {
  buyItemInTx,
  lockUserPurchases,
  ShopError,
} from "@/lib/services/shop.service";
import { loadMakerRegion } from "@/lib/services/shop-pricing.service";
import { purchaseRefusal, resolveItemPrice } from "@/lib/shop-pricing";
import { normalizeVisitorId, visitCookie } from "@/lib/visits";
import { itemNeedsShipping } from "@/lib/phone-number";
import { hasAcceptedShopTerms } from "@/lib/shop-terms";
import { isUploadedZineUrl } from "@/lib/zine";
import { formText, stripNul } from "@/lib/strip-nul";
import {
  resolveShippingPhone,
  saveUserPhoneNumber,
} from "@/lib/services/shop-phone.service";

export type MeFormState =
  | {
      error?: string;
      ok?: string;
      savedId?: string;
    }
  | undefined;

const SIGNIN_URL = "/api/auth/signin?callbackUrl=/me";

const logger = createLogger({ component: "actions-me" });

function optionalString(value: FormDataEntryValue | null): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = stripNul(value).trim();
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

const projectSchema = z
  .object({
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
    journalUrl: httpUrl.optional(),
    track: z.enum(["software", "hardware"]).default("software"),
    hackatimeProjects: hackatimeProjectList,
    aiDeclaration: z
      .string()
      .trim()
      .max(1000, "AI declaration is too long (maximum 1000 characters)")
      .optional(),
    thumbnailUrl: httpUrl.optional(),
    zineUrl: httpUrl
      .refine((url) => isUploadedZineUrl(url), "Upload your zine with the zine box.")
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.track === "hardware" && !data.githubUrl?.trim()) {
      ctx.addIssue({
        code: "custom",
        message: "A repository URL is required for hardware projects too.",
        path: ["githubUrl"],
      });
    }
    if (data.journalUrl && !isGithubJournalUrl(data.journalUrl)) {
      ctx.addIssue({ code: "custom", message: journalUrlHint, path: ["journalUrl"] });
    }
  });

function readHackatimeProjects(formData: FormData): {
  value: string[];
  ready: boolean;
} {
  const ready = formData.get("hackatimeProjectsReady") === "1";
  return { value: formData.getAll("hackatimeProject") as string[], ready };
}

async function assertHackatimeNamesUnclaimed(
  userId: string,
  names: string[],
  excludeProjectId?: string,
) {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return;
  const siblings = await prisma.project.findMany({
    where: {
      userId,
      deletedAt: null,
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

async function claimHackatimeNames(
  tx: Prisma.TransactionClient,
  userId: string,
  projectId: string,
  names: string[],
) {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return;
  for (const name of unique) {
    const key = JSON.stringify([userId, name.toLowerCase()]);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;
  }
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

async function releaseHackatimeNames(
  tx: Prisma.TransactionClient,
  userId: string,
  projectId: string,
) {
  await tx.$executeRaw`
    DELETE FROM "ProjectHackatimeClaim" WHERE "projectId" = ${projectId} AND "userId" = ${userId}
  `;
}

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
    title: formText(formData.get("title")),
    description: optionalString(formData.get("description")),
    githubUrl: optionalString(formData.get("githubUrl")),
    demoUrl: optionalString(formData.get("demoUrl")),
    journalUrl: optionalString(formData.get("journalUrl")),
    track: normalizeProjectTrack(formData.get("track")),
    hackatimeProjects: hackatime.value,
    aiDeclaration: optionalString(formData.get("aiDeclaration")),
    thumbnailUrl: optionalString(formData.get("thumbnailUrl")),
    zineUrl: optionalString(formData.get("zineUrl")),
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
      journalUrl: parsed.data.journalUrl ?? null,
      hackatimeProjects: parsed.data.hackatimeProjects,
      aiDeclaration: parsed.data.aiDeclaration ?? null,
      thumbnailUrl: parsed.data.thumbnailUrl ?? null,
      ...(formData.has("zineUrl")
        ? { zineUrl: parsed.data.zineUrl ?? null }
        : {}),
      track: parsed.data.track,
    },
    hackatimeProjectsReady: hackatime.ready,
  } as const;
}

async function findCreatedProject(userId: string, createKey: string | undefined) {
  if (!createKey) return null;
  return prisma.project.findUnique({
    where: { userId_createKey: { userId, createKey } },
    select: { id: true },
  });
}

export async function createProjectAction(
  _prev: MeFormState,
  formData: FormData,
): Promise<MeFormState> {
  const user = await getCurrentUserWithRole();
  if (!user) redirect(SIGNIN_URL);

  const createKey = z.uuid().safeParse(formData.get("createKey")).data;
  const alreadyCreated = await findCreatedProject(user.id, createKey);
  if (alreadyCreated) return { ok: "Project added.", savedId: alreadyCreated.id };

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

  const repoConflict = await findRepoConflictMessage({
    githubUrl: parsed.data.githubUrl,
    makerId: user.id
  });
  if (repoConflict) return { error: repoConflict };

  let newId = "";
  try {
    await prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: { userId: user.id, createKey, ...parsed.data },
        select: { id: true },
      });
      newId = project.id;
      // every project's owner is a member so invites, shipping and the deadweight
      // gate can rely on the roster
      await tx.projectMember.create({
        data: { projectId: project.id, userId: user.id, role: "OWNER" },
      });
      await claimHackatimeNames(
        tx,
        user.id,
        project.id,
        parsed.data.hackatimeProjects,
      );
    });
  } catch (error) {
    if (error instanceof SubmissionAccountingError)
      return { error: error.message };
    if (isUniqueViolation(error)) {
      // a concurrent submit of the same form won the insert
      const winner = await findCreatedProject(user.id, createKey);
      if (winner) return { ok: "Project added.", savedId: winner.id };
      return {
        error:
          "One of those Hackatime projects was just linked to another of your projects. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice.",
      };
    }
    // catch-all: return a friendly message instead of throwing, so the
    // Prisma error never reaches Sentry with a redacted message
    logger.warn({ err: error }, "createProjectAction database error");
    return { error: "Couldn't create project. Try again." };
  }

  revalidatePath("/me/projects");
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
    where: {
      id: projectId,
      deletedAt: null,
      OR: [{ userId: user.id }, { members: { some: { userId: user.id } } }],
    },
    select: {
      id: true,
      githubUrl: true,
      submissions: {
        where: { status: "ACCEPTED" },
        select: { id: true },
        take: 1,
      },
    },
  });
  if (!existing) return { error: "Project not found." };
  if (existing.submissions.length > 0) {
    return {
      error:
        "This project has been approved, so its details are locked. Contact an organizer if something needs to change.",
    };
  }

  const isOwner = await isProjectOwner(projectId, user.id);

  const parsed = await createProjectData(formData);
  if ("error" in parsed) return { error: parsed.error };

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

  const repoConflict =
    parsed.data.githubUrl && parsed.data.githubUrl !== existing.githubUrl
      ? await findRepoConflictMessage({
          githubUrl: parsed.data.githubUrl,
          makerId: user.id,
          projectId: existing.id,
        })
      : null;
  if (repoConflict) return { error: repoConflict };

  try {
    await prisma.$transaction(async (tx) => {
      // the project's hackatimeProjects array is the owner's; collaborators link
      // their own Hackatime projects through per-member claims instead
      const data = parsed.hackatimeProjectsReady
        ? isOwner
          ? parsed.data
          : omitHackatimeProjects(parsed.data)
        : omitHackatimeProjects(parsed.data);
      await tx.project.update({ where: { id: existing.id }, data });
      if (parsed.hackatimeProjectsReady) {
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
    if (error instanceof SubmissionAccountingError)
      return { error: error.message };
    if (isUniqueViolation(error)) {
      return {
        error:
          "One of those Hackatime projects is already linked to another of your projects. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice.",
      };
    }
    // catch-all: return a friendly message instead of throwing, so the
    // Prisma error never reaches Sentry with a redacted message
    logger.warn({ err: error }, "updateProjectAction database error");
    return { error: "Couldn't update project. Try again." };
  }

  revalidatePath("/me/projects");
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
      where: { id: projectId, userId: user.id, deletedAt: null },
      select: { id: true },
    });
    if (!existing) return { error: "Project not found." } as const;

    const measured = await tx.journalEntry.findFirst({
      where: { projectId: existing.id, capturedSeconds: { gt: 0 } },
      select: { id: true },
    });
    if (measured) {
      return {
        error:
          "This project has already claimed Hackatime time, so it can't be deleted. Deleting it would return that time to the pool. Contact an organizer if it needs to be removed.",
      } as const;
    }

    // the row stays for admins; the claims go so these names can back a new project
    await tx.projectHackatimeClaim.deleteMany({ where: { projectId: existing.id } });
    await tx.project.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });

    return { ok: "Project deleted." } as const;
  });

  revalidatePath("/me/projects");
  expireExplore();
  return result;
}

export type ShopFormState =
  { error?: string; ok?: string; trackUrl?: string } | undefined;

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
    typeof rawNote === "string"
      ? rawNote.trim().slice(0, 500) || undefined
      : undefined;

  const user = await getCurrentUserWithRole();
  if (!user) redirect("/api/auth/signin?callbackUrl=/me/shop");

  const buyQuota = await rateLimitIdentifier(
    `user:${user.id}`,
    RATE_LIMITS.shopBuy,
  );
  if (!buyQuota.allowed)
    return { error: "Too many attempts. Try again later." };

  const termsRow = await prisma.user.findUnique({
    where: { id: user.id },
    select: { shopTermsVersion: true },
  });
  if (!hasAcceptedShopTerms(termsRow?.shopTermsVersion)) {
    return { error: "Agree to the shop terms before buying anything." };
  }

  const item = await prisma.shopItem.findUnique({
    where: { id: rawItemId },
    include: { regionPrices: true },
  });
  if (!item || !item.isActive) {
    return { error: "That item isn't available right now." };
  }

  const resolution = resolveItemPrice(
    item.price,
    item.regionPrices,
    await loadMakerRegion(prisma, user.id),
  );
  const refusal = purchaseRefusal(resolution);
  if (refusal) return { error: refusal.message };
  const unitPrice = resolution.status === "priced" ? resolution.price : item.price;

  const isPassport = item.category === PASSPORT_CATEGORY;
  const shopVisitorId = normalizeVisitorId((await cookies()).get(visitCookie)?.value);

  if (isPassport && quantity !== 1) {
    return { error: "You can only buy one passport at a time." };
  }

  const shippingPhone = itemNeedsShipping(item)
    ? await resolveShippingPhone(user.id, optionalString(formData.get("phoneNumber")))
    : null;
  if (shippingPhone && !shippingPhone.ok) return { error: shippingPhone.error };

  try {
    const result = await prisma.$transaction(async (tx) => {
      if (shippingPhone?.ok && shippingPhone.changed) {
        await saveUserPhoneNumber(tx, user.id, shippingPhone.phoneNumber);
      }

      let passport: {
        orderId: string;
        recipientToken: string;
      } | null = null;

      if (isPassport) {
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
              ? `Purchased from the Embassy shop for ${unitPrice} credits. Note: ${note}`
              : `Purchased from the Embassy shop for ${unitPrice} credits.`,
          },
          select: { id: true },
        });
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
        shopVisitorId,
      );

      if (passport) {
        await tx.passportOrder.update({
          where: { id: passport.orderId },
          data: { shopOrderId: shop.orderId },
        });
      }

      return {
        passport,
        shopOrderId: shop.orderId,
        creditsSpent: shop.creditsSpent,
      };
    });

    revalidatePath("/me/shop");
    revalidatePath("/me/projects");

    const total = result.creditsSpent;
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
