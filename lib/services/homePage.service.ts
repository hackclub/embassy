import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { auditLog } from "@/lib/audit";
import { hasRole } from "@/lib/org";
import type { Role } from "@/generated/prisma/client";

export type HomePageActor = { id: string; role: Role };

export class HomePageError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export const homeBannerTones = ["INFO", "SUCCESS", "WARNING", "ERROR"] as const;
export type HomeBannerToneValue = (typeof homeBannerTones)[number];

function isSafeLink(value: string): boolean {
  // browsers read a backslash as a slash, so /\host would leave the site
  if (value.startsWith("/")) return /^\/(?![/\\])[^\\]*$/.test(value);
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function blankToNull(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? null : value;
}

export const homeBannerSchema = z.object({
  title: z
    .string({ error: "Enter a title" })
    .trim()
    .min(2, "Title is too short")
    .max(80, "Title is too long"),
  body: z.preprocess(
    blankToNull,
    z.string().trim().max(300, "Message is too long").nullable().optional(),
  ),
  tone: z.enum(homeBannerTones, { error: "Pick a tone" }),
  linkUrl: z.preprocess(
    blankToNull,
    z
      .string()
      .trim()
      .max(500, "Link is too long")
      .refine(isSafeLink, "Link must start with https:// or /")
      .nullable()
      .optional(),
  ),
  linkLabel: z.preprocess(
    blankToNull,
    z.string().trim().max(40, "Link label is too long").nullable().optional(),
  ),
  isActive: z.boolean().optional(),
});

export type HomeBannerInput = z.input<typeof homeBannerSchema>;

function assertAdmin(actor: HomePageActor): void {
  if (!hasRole(actor.role, "ADMIN")) {
    throw new HomePageError("forbidden", "You need admin access.");
  }
}

function parseBanner(input: HomeBannerInput) {
  const parsed = homeBannerSchema.safeParse(input);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid banner details";
    throw new HomePageError("invalid", `${message}.`);
  }
  const { title, body, tone, linkUrl, linkLabel, isActive } = parsed.data;
  return {
    title,
    body: body ?? null,
    tone,
    linkUrl: linkUrl ?? null,
    linkLabel: linkUrl ? (linkLabel ?? null) : null,
    isActive: isActive ?? true,
  };
}

export async function createHomeBanner(
  actor: HomePageActor,
  input: HomeBannerInput,
) {
  assertAdmin(actor);
  const data = parseBanner(input);
  const banner = await prisma.homeBanner.create({ data });

  await auditLog({
    entityType: "HomeBanner",
    entityId: banner.id,
    action: "HOME_BANNER_CREATED",
    actor: actor.id,
    actorType: "ADMIN",
    afterValue: data,
    description: "Created home banner",
  });

  return banner;
}

export async function updateHomeBanner(
  actor: HomePageActor,
  bannerId: string,
  input: HomeBannerInput,
) {
  assertAdmin(actor);
  const data = parseBanner(input);
  const before = await prisma.homeBanner.findUnique({
    where: { id: bannerId },
    select: {
      title: true,
      body: true,
      tone: true,
      linkUrl: true,
      linkLabel: true,
      isActive: true,
    },
  });
  if (!before)
    throw new HomePageError("not_found", "That banner no longer exists.");

  const banner = await prisma.homeBanner.update({
    where: { id: bannerId },
    data,
  });

  await auditLog({
    entityType: "HomeBanner",
    entityId: bannerId,
    action: "HOME_BANNER_UPDATED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: before,
    afterValue: data,
    description: "Updated home banner",
  });

  return banner;
}

export async function deleteHomeBanner(actor: HomePageActor, bannerId: string) {
  assertAdmin(actor);
  const banner = await prisma.homeBanner.findUnique({
    where: { id: bannerId },
    select: { title: true, isActive: true },
  });
  if (!banner)
    throw new HomePageError("not_found", "That banner no longer exists.");

  await prisma.homeBanner.delete({ where: { id: bannerId } });

  await auditLog({
    entityType: "HomeBanner",
    entityId: bannerId,
    action: "HOME_BANNER_DELETED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: banner,
    description: "Deleted home banner",
  });

  return { title: banner.title };
}

export async function setProjectPinned(
  actor: HomePageActor,
  projectId: string,
  pinned: boolean,
) {
  assertAdmin(actor);
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { title: true, pinnedAt: true },
  });
  if (!project)
    throw new HomePageError("not_found", "That project no longer exists.");

  const wasPinned = project.pinnedAt !== null;
  if (wasPinned === pinned) {
    return { title: project.title, isPinned: pinned, changed: false };
  }

  const won = await prisma.project.updateMany({
    where: { id: projectId, pinnedAt: wasPinned ? { not: null } : null },
    data: { pinnedAt: pinned ? new Date() : null },
  });
  if (won.count === 0) {
    return { title: project.title, isPinned: pinned, changed: false };
  }

  await auditLog({
    entityType: "Project",
    entityId: projectId,
    action: "PROJECT_PIN_CHANGED",
    actor: actor.id,
    actorType: "ADMIN",
    beforeValue: { isPinned: wasPinned },
    afterValue: { isPinned: pinned },
    description: `${pinned ? "Pinned project to" : "Unpinned project from"} the home page`,
  });

  return { title: project.title, isPinned: pinned, changed: true };
}
