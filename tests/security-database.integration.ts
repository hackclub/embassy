// Opt-in integration checks. Only the dedicated disposable database is allowed.
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { Pool } from "pg";

const url = new URL(process.env.DATABASE_URL ?? "");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/audit");
assert.equal(url.username, "audit");
assert.equal(process.env.ALLOW_DISPOSABLE_DB_RESET, "embassy-audit-postgres", "explicit disposable database acknowledgement required");
const pool = new Pool({ connectionString: url.href });
try {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  for (const dir of (await readdir("prisma/migrations")).sort()) {
    if (dir === "migration_lock.toml") continue;
    await pool.query(await Bun.file(`prisma/migrations/${dir}/migration.sql`).text());
  }
  const { prisma } = await import("../lib/prisma");
  const { runRetentionPurge } = await import("../lib/services/retention");
  const { lockSubmissionUser, assertSubmissionCanBeCreated } = await import("../lib/submission-accounting");
  try {
    const org = await prisma.org.create({ data: { name: "Integration", slug: "integration" } });
    const ysws = await prisma.ySWS.create({ data: { name: "Integration", slug: "integration", orgId: org.id } });
    const old = new Date("2020-01-01");
    const recipient = await prisma.user.create({ data: { email: "recipient@example.test" } });
    // No other PII or children: the creator link alone must qualify for purge.
    const linkOnly = await prisma.passportOrder.create({ data: {
      orgId: org.id, yswsId: ysws.id, totalQuantity: 1, currentState: "CANCELLED", createdFrom: "test", updatedAt: old,
      createdByUserId: recipient.id,
    } });
    const recent = await prisma.passportOrder.create({ data: {
      orgId: org.id, yswsId: ysws.id, totalQuantity: 1, currentState: "DELIVERED", createdFrom: "test",
      createdByUserId: recipient.id,
    } });
    const closed = await prisma.passportOrder.create({ data: {
      orgId: org.id, yswsId: ysws.id, totalQuantity: 1, currentState: "DELIVERED", createdFrom: "test", updatedAt: old,
      recipientTokenHash: "hash-only-leftover", createdByUserId: recipient.id,
      recipients: { create: [{ email: "one@example.test", name: "One" }, { email: "two@example.test", addressLine1: "sensitive" }] },
      shipments: { create: { recipientEmail: "one@example.test" } },
    } });
    const active = await prisma.passportOrder.create({ data: {
      orgId: org.id, yswsId: ysws.id, totalQuantity: 1, createdFrom: "test", updatedAt: old, recipientEmail: "active@example.test", createdByUserId: recipient.id,
    } });
    assert.equal((await runRetentionPurge()).recipientPiiScrubbed, 2);
    const purgedLink = await prisma.passportOrder.findUniqueOrThrow({ where: { id: linkOnly.id } });
    assert.equal(purgedLink.createdByUserId, null);
    assert.equal(purgedLink.updatedAt.getTime(), old.getTime());
    assert.equal((await prisma.passportOrder.findUniqueOrThrow({ where: { id: recent.id } })).createdByUserId, recipient.id);
    assert.equal((await prisma.passportOrder.findUniqueOrThrow({ where: { id: active.id } })).createdByUserId, recipient.id);
    const result = await prisma.passportOrder.findUniqueOrThrow({ where: { id: closed.id }, include: { recipients: true, shipments: true } });
    assert.equal(result.recipientTokenHash, null);
    assert.equal(result.createdByUserId, null);
    assert.ok(result.recipients.every(r => r.email === `purged-${r.id}@retention.invalid` && r.name === null && r.addressLine1 === null));
    assert.ok(result.shipments.every(s => s.recipientEmail === null));
    assert.equal((await prisma.passportOrder.findUniqueOrThrow({ where: { id: active.id } })).recipientEmail, "active@example.test");
    assert.equal((await runRetentionPurge()).recipientPiiScrubbed, 0);

    const user = await prisma.user.create({ data: { email: "maker@example.test", hackatimeUid: "integration-maker" } });
    const project = await prisma.project.create({ data: { userId: user.id, title: "Integration" } });
    const source = { hackatimeSourceUid: "integration-maker", hackatimeSourceProjects: ["one-source"], hackatimeSourceStartDate: "2026-09-01" };
    const create = () => prisma.$transaction(async tx => {
      await lockSubmissionUser(tx, user.id);
      await assertSubmissionCanBeCreated(tx, user.id, project.id, source);
      return tx.submission.create({ data: { userId: user.id, projectId: project.id, title: "Integration", ...source } });
    }, { isolationLevel: "ReadCommitted" });
    const concurrent = await Promise.allSettled([create(), create()]);
    assert.equal(concurrent.filter(r => r.status === "fulfilled").length, 1);
    assert.equal(await prisma.submission.count({ where: { userId: user.id } }), 1);
    console.log("PostgreSQL: all migrations, atomic retention, idempotent purge, active-order preservation, concurrent submission checks passed");
  } finally { await prisma.$disconnect(); }
} finally { await pool.end(); }
process.exit(0);
