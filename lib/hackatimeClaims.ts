import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isUniqueViolation } from "@/lib/db-retry";
import { SubmissionAccountingError } from "@/lib/submission-accounting";
import { assertNamesNotReserved } from "@/lib/reservedNames";

export const hackatimeProjectList = z
  .union([z.string(), z.array(z.string())])
  .nullish()
  .transform((value) => {
    const raw = value == null ? [] : Array.isArray(value) ? value : [value];
    return [...new Set(raw.map((name) => name.trim()).filter(Boolean))];
  })
  .refine((names) => names.length <= 10, "Link at most 10 Hackatime projects")
  .refine(
    (names) => names.every((name) => name.length <= 120),
    "Hackatime project name is too long",
  );

export function readHackatimeProjects(formData: FormData): {
  value: string[];
  ready: boolean;
} {
  const ready = formData.get("hackatimeProjectsReady") === "1";
  return { value: formData.getAll("hackatimeProject") as string[], ready };
}

export async function assertHackatimeNamesUnclaimed(
  userId: string,
  names: string[],
  excludeProjectId?: string,
  db: Prisma.TransactionClient = prisma,
) {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return;
  const siblings = await db.project.findMany({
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

export async function findHackatimeClaim(
  db: Prisma.TransactionClient,
  userId: string,
  projectId: string,
  names: string[],
): Promise<{ name: string; title: string } | null> {
  const clash = await db.$queryRaw<{ name: string; title: string }[]>`
    SELECT c."name", p."title"
      FROM "ProjectHackatimeClaim" c
      JOIN "Project" p ON p."id" = c."projectId"
     WHERE c."userId" = ${userId}
       AND c."projectId" <> ${projectId}
       AND lower(c."name") = ANY(${names.map((name) => name.toLowerCase())}::text[])
     LIMIT 1
  `;
  return clash[0] ?? null;
}

export async function claimHackatimeNames(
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
  const clash = await findHackatimeClaim(tx, userId, projectId, unique);
  if (clash) {
    throw new SubmissionAccountingError(
      `“${clash.name}” is already linked to “${clash.title}”. Each Hackatime project can back only one Embassy project, or its tracked time gets counted twice. Unlink it there first.`,
    );
  }
  // after the claim lookup: a project deleted meanwhile has dropped its claims by now
  await assertNamesNotReserved(tx, userId, projectId, unique);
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

export async function releaseHackatimeNames(
  tx: Prisma.TransactionClient,
  userId: string,
  projectId: string,
) {
  await tx.$executeRaw`
    DELETE FROM "ProjectHackatimeClaim" WHERE "projectId" = ${projectId} AND "userId" = ${userId}
  `;
}
