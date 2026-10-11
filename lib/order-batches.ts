import { Prisma } from "../generated/prisma/client";
import { prisma } from "@/lib/prisma";

export type OrgScope = readonly string[] | null;

export type OrderBatchRow = {
  id: string;
  name: string;
  createdAt: string;
  orderCount: number;
};

type PassportOrgIdColumn = '"PassportOrder"."orgId"' | '"p"."orgId"' | '"po"."orgId"';

function scopeFragment(orgs: OrgScope, orgIdColumn: PassportOrgIdColumn) {
  return Prisma.sql`(${orgs === null}::boolean OR COALESCE(${Prisma.raw(orgIdColumn)} = ANY(${[...(orgs ?? [])]}::text[]), false))`;
}

const BATCH_WORDS = [
  "apple", "orange", "mango", "peach", "grape", "lemon", "melon", "berry",
  "comet", "rocket", "planet", "star", "moon", "cloud", "river", "forest",
  "tiger", "panda", "koala", "otter", "fox", "wolf", "bear", "hawk",
  "pixel", "glider", "dither", "sprite", "vector", "laser", "sonar", "radar",
  "maple", "cedar", "birch", "coral", "amber", "jade", "onyx", "pearl",
];

function randomName(): string {
  const pick = () => BATCH_WORDS[Math.floor(Math.random() * BATCH_WORDS.length)]!;
  const a = pick();
  let b = pick();
  if (b === a) b = pick();
  return `${a}-${b}`;
}

type BatchNameRow = { name: string };

async function nameTaken(name: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<BatchNameRow[]>`
    SELECT "name" FROM "OrderBatch" WHERE "name" = ${name} LIMIT 1
  `;
  return rows.length > 0;
}

export async function generateBatchName(): Promise<string> {
  for (let attempt = 0; attempt < 25; attempt++) {
    const base = randomName();
    const name = attempt === 0 ? base : `${base}-${attempt + 1}`;
    if (!(await nameTaken(name))) return name;
  }
  return `batch-${Date.now().toString(36)}`;
}

export async function createPassportBatch(
  orderIds: string[],
  orgs: OrgScope,
  name?: string,
): Promise<{ id: string; name: string }> {
  const clean = [...new Set(orderIds.filter(Boolean))];
  if (clean.length === 0) throw new Error("Select at least one order.");
  const visible = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "PassportOrder"
    WHERE "id" = ANY(${clean}::text[]) AND ${scopeFragment(orgs, '"PassportOrder"."orgId"')}
  `;
  if (visible.length !== clean.length) {
    throw new Error("Some of those orders aren't yours to batch.");
  }
  const finalName = name?.trim() || (await generateBatchName());
  if (await nameTaken(finalName)) {
    throw new Error(`A batch called "${finalName}" already exists.`);
  }
  type Row = { id: string; name: string };
  const created = await prisma.$queryRaw<Row[]>`
    INSERT INTO "OrderBatch" ("id", "name", "createdAt", "updatedAt")
    VALUES (gen_random_uuid()::text, ${finalName}, now(), now())
    RETURNING "id", "name"
  `;
  const batch = created[0];
  if (!batch) throw new Error("Couldn't create the batch. Try again.");
  await prisma.$executeRaw`
    DELETE FROM "OrderBatchPassport"
    WHERE "orderId" = ANY(${clean})
  `;
  await prisma.$executeRaw`
    INSERT INTO "OrderBatchPassport" ("batchId", "orderId")
    SELECT ${batch.id}, unnest(${clean}::text[])
  `;
  return batch;
}

export async function orgScopeFor(actor: {
  id: string;
  role: string;
}): Promise<OrgScope> {
  if (actor.role === "SUPERADMIN") return null;
  const { isBypassUser } = await import("@/lib/bypass");
  if (isBypassUser(actor.id)) return null;
  const memberships = await prisma.orgMember.findMany({
    where: { userId: actor.id },
    select: { orgId: true },
  });
  return memberships.map((m) => m.orgId);
}

export async function listPassportBatches(orgs: OrgScope): Promise<OrderBatchRow[]> {
  type Row = { id: string; name: string; createdAt: Date; orderCount: bigint };
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT b."id", b."name", b."createdAt",
           COUNT(m."orderId")::bigint AS "orderCount"
    FROM "OrderBatch" b
    LEFT JOIN "OrderBatchPassport" m ON m."batchId" = b."id"
    LEFT JOIN "PassportOrder" po ON po."id" = m."orderId"
    WHERE ${scopeFragment(orgs, '"po"."orgId"')}
    GROUP BY b."id", b."name", b."createdAt"
    ORDER BY b."createdAt" DESC
  `;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: r.createdAt.toISOString(),
    orderCount: Number(r.orderCount),
  }));
}

export async function passportOrdersInBatch(
  batchId: string,
  orgs: OrgScope,
): Promise<
  { id: string; recipientName: string | null; recipientEmail: string | null; currentState: string }[]
> {
  const rows = await prisma.$queryRaw<
    { id: string; recipientName: string | null; recipientEmail: string | null; currentState: string }[]
  >`
    SELECT p."id", p."recipientName", p."recipientEmail", p."currentState"
    FROM "OrderBatchPassport" m
    JOIN "PassportOrder" p ON p."id" = m."orderId"
    WHERE m."batchId" = ${batchId} AND ${scopeFragment(orgs, '"p"."orgId"')}
    ORDER BY p."createdAt" ASC
  `;
  return rows;
}

export async function deletePassportBatch(
  batchId: string,
  orgs: OrgScope,
): Promise<{ name: string; released: number }> {
  type Row = { name: string };
  const foreign = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p."id" FROM "OrderBatchPassport" m
    JOIN "PassportOrder" p ON p."id" = m."orderId"
    WHERE m."batchId" = ${batchId} AND NOT (${scopeFragment(orgs, '"p"."orgId"')})
  `;
  if (foreign.length > 0) {
    throw new Error("That batch includes orders from an org you don't have access to.");
  }
  const found = await prisma.$queryRaw<Row[]>`
    SELECT "name" FROM "OrderBatch" WHERE "id" = ${batchId} LIMIT 1
  `;
  const name = found[0]?.name ?? "batch";
  const released = await prisma.$executeRaw`
    DELETE FROM "OrderBatchPassport" WHERE "batchId" = ${batchId}
  `;
  await prisma.$executeRaw`DELETE FROM "OrderBatch" WHERE "id" = ${batchId}`;
  return { name, released: Number(released) };
}
