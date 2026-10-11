/**
 * Soft-unlink Hackatime for accounts whose token no longer authenticates.
 *
 * Clears only the link pointer on User; the Account row and providerAccountId
 * are left in place so the link stays auditable and reversible. Restore with
 * scripts/relink-hackatime.ts --restore <backup.json>.
 *
 *   bun scripts/relink-hackatime.ts            # dry run, prints the plan
 *   bun scripts/relink-hackatime.ts --apply    # writes
 *   bun scripts/relink-hackatime.ts --restore backup.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { prisma } from "../lib/prisma";
import { readTrackedTime } from "../lib/hackatime";

const BACKUP = "/tmp/opencode/hackatime-unlink-backup.json";

async function plan() {
  const users = await prisma.$queryRawUnsafe<
    Array<{ id: string; email: string; uid: string; tokenEnc: string | null }>
  >(
    `SELECT u.id, u.email, u."hackatimeUid" AS uid, u."hackatimeTokenEncrypted" AS "tokenEnc"
     FROM "User" u WHERE u."hackatimeUid" IS NOT NULL ORDER BY u.email`,
  );

  const rows: Array<Record<string, string | boolean | null>> = [];
  for (const u of users) {
    const account = await prisma.account.findFirst({
      where: { provider: "hackatime", providerAccountId: u.uid },
      select: { id: true, access_token: true },
    });
    const read = account?.access_token
      ? await readTrackedTime(account.access_token, ["__probe__"], "2026-10-10")
      : ({ kind: "expired" } as const);
    rows.push({
      id: u.id,
      email: u.email,
      uid: u.uid,
      tokenEnc: u.tokenEnc,
      accountId: account?.id ?? null,
      expired: read.kind === "expired",
    });
  }
  return rows;
}

async function apply() {
  const rows = await plan();
  writeFileSync(BACKUP, JSON.stringify(rows, null, 2));
  const dead = rows.filter((r) => r.expired === true);
  console.log(`backup written to ${BACKUP} (${rows.length} rows)`);
  console.log(`${dead.length} of ${rows.length} linked accounts authenticate as dead\n`);
  for (const r of dead) console.log(`  ${String(r.email).padEnd(38)} uid=${r.uid}`);

  const ids = dead.map((r) => String(r.id));
  const res = await prisma.$executeRawUnsafe(
    `UPDATE "User" SET "hackatimeUid" = NULL, "hackatimeTokenEncrypted" = NULL
     WHERE id = ANY($1::text[])`,
    [ids],
  );
  console.log(`\nunlinked ${res} users`);
  await prisma.$disconnect();
}

async function restore(file: string) {
  const rows = JSON.parse(readFileSync(file, "utf8")) as Array<{
    id: string;
    uid: string;
    tokenEnc: string | null;
  }>;
  for (const r of rows) {
    await prisma.$executeRawUnsafe(
      `UPDATE "User" SET "hackatimeUid" = $2, "hackatimeTokenEncrypted" = $3 WHERE id = $1`,
      [r.id, r.uid, r.tokenEnc],
    );
  }
  console.log(`restored ${rows.length} links`);
  await prisma.$disconnect();
}

const args = process.argv.slice(2);
if (args[0] === "--restore") {
  await restore(args[1] ?? BACKUP);
} else if (args[0] === "--apply") {
  await apply();
} else {
  const rows = await plan();
  console.log(`dry run — ${rows.length} linked, would unlink:\n`);
  for (const r of rows.filter((x) => x.expired === true)) {
    console.log(`  ${String(r.email).padEnd(38)} uid=${r.uid}`);
  }
  await prisma.$disconnect();
}