import { Prisma } from "../generated/prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * The orgs a batch query is allowed to touch.
 *
 * `null` means unrestricted, and is only ever produced by the caller for a
 * SUPERADMIN (or the local auth-bypass identity). It is a *required* argument
 * rather than a default so a batch function added later cannot silently inherit
 * "every org": forgetting to scope is a type error rather than a data leak.
 *
 * An empty array is a real scope — it matches nothing — which is what makes a
 * non-member admin fail closed rather than fall through to unrestricted.
 */
export type OrgScope = readonly string[] | null;

export type OrderBatchRow = {
  id: string;
  name: string;
  createdAt: string;
  orderCount: number;
};

/**
 * SQL fragment restricting a query to `orgs`.
 *
 * Written as a boolean flag rather than a conditional `Prisma.sql` so there is
 * one statement rather than two divergent ones, and the org ids stay *bound
 * parameters* — string-building this fragment would put a caller-influenced
 * value into the SQL text.
 *
 * The cast is what makes it work: the first parameter binds `true` when
 * unrestricted and `false` otherwise, and `TRUE OR <anything>` is TRUE in SQL's
 * three-valued logic, so an unrestricted caller keeps every row while a scoped
 * one is filtered. `?? []` guarantees the array parameter is never null, so an
 * empty scope compares against `= ANY('{}')` → false (no rows) rather than NULL
 * (unknown, which would *pass* a WHERE clause). Callers qualify `"orgId"` to
 * whichever table the predicate belongs to.
 */
function scopeFragment(orgs: OrgScope) {
  return Prisma.sql`(${orgs === null}::boolean OR "orgId" = ANY(${[...(orgs ?? [])]}::text[]))`;
}

/** Word pool for batch names like apple-orange. */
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

/** A unique apple-orange style name, with a numeric suffix on collision. */
export async function generateBatchName(): Promise<string> {
  for (let attempt = 0; attempt < 25; attempt++) {
    const base = randomName();
    const name = attempt === 0 ? base : `${base}-${attempt + 1}`;
    if (!(await nameTaken(name))) return name;
  }
  return `batch-${Date.now().toString(36)}`;
}

export async function listBatches(): Promise<OrderBatchRow[]> {
  type Row = { id: string; name: string; createdAt: Date; orderCount: bigint };
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT b."id", b."name", b."createdAt",
           COUNT(o."id")::bigint AS "orderCount"
    FROM "OrderBatch" b
    LEFT JOIN "ShopOrder" o ON o."batchId" = b."id"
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

/** orderId -> batch name for the given orders. */
export async function batchNameByOrder(orderIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (orderIds.length === 0) return out;
  type Row = { orderId: string; batchName: string };
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT o."id" AS "orderId", b."name" AS "batchName"
    FROM "ShopOrder" o
    JOIN "OrderBatch" b ON b."id" = o."batchId"
    WHERE o."id" = ANY(${orderIds})
  `;
  for (const r of rows) out.set(r.orderId, r.batchName);
  return out;
}

export async function createBatch(orderIds: string[], name?: string): Promise<{ id: string; name: string }> {
  const clean = [...new Set(orderIds.filter(Boolean))];
  if (clean.length === 0) throw new Error("Select at least one order.");
  const finalName = name?.trim() || (await generateBatchName());
  if (await nameTaken(finalName)) throw new Error(`A batch called "${finalName}" already exists.`);
  type Row = { id: string; name: string };
  const created = await prisma.$queryRaw<Row[]>`
    INSERT INTO "OrderBatch" ("id", "name", "createdAt", "updatedAt")
    VALUES (gen_random_uuid()::text, ${finalName}, now(), now())
    RETURNING "id", "name"
  `;
  const batch = created[0];
  if (!batch) throw new Error("Couldn't create the batch. Try again.");
  await prisma.$executeRaw`
    UPDATE "ShopOrder" SET "batchId" = ${batch.id}, "updatedAt" = now()
    WHERE "id" = ANY(${clean})
  `;
  return batch;
}

export async function setOrderBatch(orderId: string, batchId: string | null): Promise<void> {
  if (batchId) {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "OrderBatch" WHERE "id" = ${batchId} LIMIT 1
    `;
    if (rows.length === 0) throw new Error("That batch no longer exists.");
  }
  await prisma.$executeRaw`
    UPDATE "ShopOrder" SET "batchId" = ${batchId}, "updatedAt" = now()
    WHERE "id" = ${orderId}
  `;
}

/** Passenger batch support. The table is keyed the same way (membership rows
    pointing at an order id) but the order lives in PassportOrder. */

/** Drops a passport order into a batch, moving it out of any other first. */
export async function createPassportBatch(
  orderIds: string[],
  orgs: OrgScope,
  name?: string,
): Promise<{ id: string; name: string }> {
  const clean = [...new Set(orderIds.filter(Boolean))];
  if (clean.length === 0) throw new Error("Select at least one order.");
  // Re-bucketing is a write to someone else's order, so the ids are checked
  // against the caller's scope before the batch row exists. A partial match is
  // refused rather than trimmed: silently dropping the ids an admin may not
  // touch would make a batch mean something different from what was asked for,
  // and would let a foreign order be quietly *un*filed from its existing batch.
  const visible = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "PassportOrder"
    WHERE "id" = ANY(${clean}::text[]) AND ${scopeFragment(orgs)} ON "PassportOrder"."orgId"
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
  // A batch is one pile: clear any prior membership first, then insert.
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

/** Batches with their passport order counts. */
export async function listPassportBatches(): Promise<OrderBatchRow[]> {
  type Row = { id: string; name: string; createdAt: Date; orderCount: bigint };
  const rows = await prisma.$queryRaw<Row[]>`
    SELECT b."id", b."name", b."createdAt",
           COUNT(m."orderId")::bigint AS "orderCount"
    FROM "OrderBatch" b
    LEFT JOIN "OrderBatchPassport" m ON m."batchId" = b."id"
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

/**
 * Passport orders in a batch, for status updates and email export.
 *
 * Scoped on `PassportOrder."orgId"` — the same column the single-order form
 * checks via `requireOrderAccess` — rather than trusting the caller to have
 * filtered. `batchId` is attacker-supplied, so the predicate belongs here,
 * beside the join that would otherwise hand back every org's recipients.
 */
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
    WHERE m."batchId" = ${batchId} AND ${scopeFragment(orgs)} ON p."orgId"
    ORDER BY p."createdAt" ASC
  `;
  return rows;
}

/** Deletes a passport batch, its orders are untouched, unlinked. */
export async function deletePassportBatch(
  batchId: string,
  orgs: OrgScope,
): Promise<{ name: string; released: number }> {
  type Row = { name: string };
  // Deleting a batch unlinks other orgs' orders out of it, so the scope test is
  // "every order in this batch is mine", not "some of them are". One foreign
  // order makes the whole batch off-limits rather than half-deletable.
  const foreign = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p."id" FROM "OrderBatchPassport" m
    JOIN "PassportOrder" p ON p."id" = m."orderId"
    WHERE m."batchId" = ${batchId} AND NOT (${scopeFragment(orgs)})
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

/** Deletes the batch, orders stay put, unlinked. */
export async function deleteBatch(batchId: string): Promise<{ name: string; released: number }> {
  type Row = { name: string };
  const found = await prisma.$queryRaw<Row[]>`
    SELECT "name" FROM "OrderBatch" WHERE "id" = ${batchId} LIMIT 1
  `;
  const name = found[0]?.name ?? "batch";
  const released = await prisma.$executeRaw`
    UPDATE "ShopOrder" SET "batchId" = NULL, "updatedAt" = now()
    WHERE "batchId" = ${batchId}
  `;
  await prisma.$executeRaw`DELETE FROM "OrderBatch" WHERE "id" = ${batchId}`;
  return { name, released: Number(released) };
}
