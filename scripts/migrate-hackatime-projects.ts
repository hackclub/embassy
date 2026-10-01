#!/usr/bin/env bun
// One-off, idempotent migration (raw SQL; no Prisma engine).
import { readFile } from "node:fs/promises";
import { prisma } from "../lib/prisma";

const MIGRATION = "20260930090000_hackatime_projects_multi";

const columnExists = async (table: string, column: string): Promise<boolean> => {
  const rows = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
    `SELECT count(*)::bigint AS n FROM information_schema.columns
     WHERE table_name = $1 AND column_name = $2`,
    table,
    column,
  );
  return Number(rows[0]!.n) > 0;
};

const statements: string[] = [];
if (!(await columnExists("Project", "hackatimeProjects"))) {
  statements.push(
    `ALTER TABLE "Project" ADD COLUMN "hackatimeProjects" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]`,
    `UPDATE "Project" SET "hackatimeProjects" = ARRAY["hackatimeProject"]
     WHERE "hackatimeProject" IS NOT NULL AND btrim("hackatimeProject") <> ''`,
  );
}
if (!(await columnExists("Submission", "hackatimeSourceProjects"))) {
  statements.push(
    `ALTER TABLE "Submission" ADD COLUMN "hackatimeSourceProjects" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]`,
    `UPDATE "Submission" SET "hackatimeSourceProjects" = ARRAY["hackatimeSourceProject"]
     WHERE "hackatimeSourceProject" IS NOT NULL AND btrim("hackatimeSourceProject") <> ''`,
  );
}
if (await columnExists("Project", "hackatimeProject")) {
  statements.push(`ALTER TABLE "Project" DROP COLUMN "hackatimeProject"`);
}
if (await columnExists("Submission", "hackatimeSourceProject")) {
  statements.push(
    `DROP INDEX IF EXISTS "Submission_hackatimeSourceUid_hackatimeSourceProject_idx"`,
    `ALTER TABLE "Submission" DROP COLUMN "hackatimeSourceProject"`,
    `CREATE INDEX IF NOT EXISTS "Submission_hackatimeSourceUid_hackatimeSourceProjects_idx"
     ON "Submission" USING GIN ("hackatimeSourceProjects")`,
  );
}

for (const sql of statements) {
  await prisma.$executeRawUnsafe(sql);
  console.log("applied:", sql.split("\n")[0]!.slice(0, 80));
}

// Keep the migration ledger in step so a later `migrate deploy` is a no-op.
const dir = new URL("../prisma/migrations/", import.meta.url);
const file = await readFile(new URL(`${MIGRATION}/migration.sql`, dir), "utf8");
await prisma.$executeRawUnsafe(
  `INSERT INTO "_prisma_migrations" (id, migration_name, checksum, started_at, finished_at, applied_steps_count, rolled_back_at)
   SELECT md5($1::text || clock_timestamp()::text), $1::text, $2::text, now(), now(), 1, NULL
   WHERE NOT EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE migration_name = $1::text)`,
  MIGRATION,
  new Bun.CryptoHasher("sha256").update(file).digest("hex"),
);

const rows = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
  `SELECT count(*)::bigint AS n FROM "Project" WHERE cardinality("hackatimeProjects") > 0`,
);
console.log("projects with a linked Hackatime source:", Number(rows[0]!.n));

await prisma.$disconnect();
