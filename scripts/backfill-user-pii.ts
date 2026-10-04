#!/usr/bin/env bun
// Re-writes existing User rows so their HCA identity and address fields are
// encrypted at rest.
//
//   bun scripts/backfill-user-pii.ts            (dry run — the default)
//   bun scripts/backfill-user-pii.ts --apply    (actually rewrite)
//
// Why this is a separate script and not a migration: encrypting needs
// PII_ENCRYPTION_KEY, which is a runtime secret and must never appear in a
// migration file or in the migration history. A Prisma migration runs DDL only
// and has no access to application secrets by design, so the backfill has to be
// an application-level operation.
//
// Dry run by default for the same reason `run-retention.ts` is: this rewrites
// identity columns on every user, and a mistake here is not recoverable from a
// backup you can be sure is current. Preview the exact row and column counts
// first.
//
// Idempotent. A field that is already an envelope is left alone, so re-running
// is safe and an interrupted run can simply be repeated.
//
// PII is never printed. Counts, ids and field names only — a backfill that logs
// the values it is protecting would undo itself.

import { prisma } from "../lib/prisma";
import { encryptIfPlaintext, isEncryptedEnvelope, USER_PII_FIELDS } from "../lib/encryption";

const args = process.argv.slice(2);
const unknown = args.filter((a) => a !== "--apply");
if (unknown.length > 0) {
  console.error(
    `backfill-user-pii: unknown argument(s): ${unknown.join(", ")}\n` +
      `usage: bun scripts/backfill-user-pii.ts            (dry run, changes nothing)\n` +
      `       bun scripts/backfill-user-pii.ts --apply    (rewrite rows)`,
  );
  process.exit(2);
}
const apply = args.includes("--apply");

// Checked before anything else, and required in BOTH modes.
//
// A dry run that reported "0 rows need rewriting" purely because the key was
// missing would be worse than useless: it looks like a clean bill of health for
// the one thing this script exists to check. The count is only meaningful if the
// classifier can tell an envelope from plaintext, which needs no key -- but the
// run is pointless without one, since nobody is going to apply it.
if (!process.env.PII_ENCRYPTION_KEY) {
  console.error(
    "backfill-user-pii: PII_ENCRYPTION_KEY is not set, so this run cannot tell you " +
      "anything useful. Nothing was read and nothing was changed.\n" +
      "  It must be the SAME key that encrypted the existing PassportRecipient " +
      "addresses and Hackatime tokens. A different key makes every value written " +
      "here unreadable, and the read path falls back to showing the envelope.",
  );
  process.exit(1);
}

type Row = Record<string, string | null>;

/** Which of USER_PII_FIELDS hold something, and which of those are plaintext. */
function classify(user: Row) {
  const present: string[] = [];
  const plaintext: string[] = [];
  for (const field of USER_PII_FIELDS) {
    const value = user[field];
    if (typeof value !== "string" || value === "") continue;
    present.push(field);
    if (!isEncryptedEnvelope(value)) plaintext.push(field);
  }
  return { present, plaintext };
}

const pageSize = 200;
let scanned = 0;
let usersToTouch = 0;
let fieldsToWrite = 0;
const byField = new Map<string, number>();
let written = 0;
let failed = 0;
const failures: string[] = [];

try {
  if (!apply) {
    console.log(
      "backfill-user-pii: DRY RUN — no row was changed. Re-run with --apply to rewrite.",
    );
  }

  // Cursor pagination rather than offset: this runs while people are signing in,
  // and offset skips rows as the table shifts underneath it.
  let cursor: string | undefined;
  for (;;) {
    // Built from USER_PII_FIELDS rather than hardcoded, so adding a field to
    // that list cannot be silently missed here.
    const select = Object.fromEntries(
      ["id", ...USER_PII_FIELDS].map((f) => [f, true]),
    ) as { id: true } & Record<(typeof USER_PII_FIELDS)[number], true>;
    const batch: (Row & { id: string })[] = await prisma.user.findMany({
      take: pageSize,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: { id: "asc" },
      select,
    });
    if (batch.length === 0) break;

    for (const user of batch) {
      scanned++;
      const { plaintext } = classify(user);
      if (plaintext.length === 0) continue;
      usersToTouch++;
      fieldsToWrite += plaintext.length;
      for (const f of plaintext) byField.set(f, (byField.get(f) ?? 0) + 1);
      if (!apply) continue;

      const data: Row = {};
      for (const field of plaintext) {
        data[field] = await encryptIfPlaintext(user[field]);
      }
      try {
        await prisma.user.update({
          where: { id: user.id },
          data: data as never,
        });
        written++;
      } catch (e) {
        // One bad row must not abandon the rest: a single encrypted value that
        // cannot be written would otherwise leave the run permanently
        // half-done with no record of which rows still need it.
        failed++;
        if (failures.length < 20) {
          failures.push(`${user.id}: ${(e as Error).message.slice(0, 160)}`);
        }
      }
    }

    cursor = batch[batch.length - 1]!.id;
    if (batch.length < pageSize) break;
  }

  console.log(`backfill-user-pii: scanned ${scanned} user row(s)`);
  console.log(
    `backfill-user-pii: ${usersToTouch} row(s) hold at least one plaintext field, ` +
      `${fieldsToWrite} field value(s) in total`,
  );
  for (const [field, n] of [...byField.entries()].sort()) {
    console.log(`  ${field.padEnd(16)} ${n}`);
  }
  // birthdate is excluded from USER_PII_FIELDS on purpose: it is a DateTime
  // column and calculateAge -- the over-18 gate -- does arithmetic on it.
  // Printed so nobody reads a clean run as "all PII is now encrypted".
  console.log(
    "backfill-user-pii: note — birthdate is NOT touched. It is a DateTime column and is " +
      "still cleartext (OPEN_QUESTIONS Q22).",
  );

  if (apply) {
    console.log(`backfill-user-pii: rewrote ${written} row(s), ${failed} failed`);
    if (failed > 0) {
      for (const f of failures) console.error(`  ${f}`);
      console.error(
        `backfill-user-pii: ${failed} row(s) did not write. Re-run to retry them; ` +
          `already-encrypted fields are skipped, so a re-run only touches what is left.`,
      );
      process.exitCode = 1;
    }
  } else {
    console.log("backfill-user-pii: nothing was written.");
  }
} finally {
  await prisma.$disconnect();
}
