#!/usr/bin/env bun

/**
 * Rewrites legacy plaintext PII into encrypted envelopes.
 *
 * `decryptPII` is fail-closed: a value that is neither `v1:iv:data` nor an
 * unversioned `iv:data` envelope is refused rather than returned as-is. Rows
 * written before that hardening still hold plaintext, so every read of them
 * throws and lands in Sentry as `pii_legacy_plaintext_read`. Affected makers
 * lose their Hackatime and Lapse links (both read paths return null on a
 * decrypt failure), which means they cannot submit a project.
 *
 * This script re-encrypts those values in place. It is the fix; the fail-closed
 * read is the intended behaviour, not a bug to soften.
 *
 * Scope: every column the app encrypts at rest EXCEPT the User identity fields,
 * which `backfill-user-pii.ts` already owns. Run that one too if its dry run
 * reports plaintext.
 *
 * Dry run by default. Nothing is written without --apply, and a partial run is
 * safe to repeat: values that are already envelopes are skipped, so a re-run
 * only touches what is left.
 *
 * Only counts are ever logged. No value, and no prefix of a value, is printed.
 */

import { prisma } from "../lib/prisma";
import { encryptIfPlaintext, isEncryptedEnvelope } from "../lib/encryption";

const args = process.argv.slice(2);
const unknown = args.filter((a) => a !== "--apply");
if (unknown.length > 0) {
  console.error(
    `backfill-encryption-envelopes: unknown argument(s): ${unknown.join(", ")}\n` +
      `usage: bun scripts/backfill-encryption-envelopes.ts            (dry run, changes nothing)\n` +
      `       bun scripts/backfill-encryption-envelopes.ts --apply    (rewrite rows)`,
  );
  process.exit(2);
}
const apply = args.includes("--apply");

if (!process.env.PII_ENCRYPTION_KEY) {
  console.error(
    "backfill-encryption-envelopes: PII_ENCRYPTION_KEY is not set, so this run can " +
      "neither read the existing envelopes nor write new ones. Nothing was read and " +
      "nothing was changed.\n" +
      "  It must be the SAME key that wrote the current envelopes. A different key " +
      "makes every value written here unreadable, and the read path returns null " +
      "instead of falling back to plaintext.",
  );
  process.exit(1);
}

type Row = Record<string, string | null>;

const PAGE = 200;

type Target = {
  label: string;
  fields: readonly string[];
  list: (cursor?: string) => Promise<(Row & { id: string })[]>;
  update: (id: string, data: Record<string, string>) => Promise<unknown>;
};

/** Fields whose plaintext a re-run must never rewrite: they are hashes or ids. */
const targets: Target[] = [
  {
    label: "User.hackatimeTokenEncrypted / User.lapseTokenEncrypted",
    fields: ["hackatimeTokenEncrypted", "lapseTokenEncrypted"],
    list: (cursor) =>
      prisma.user.findMany({
        take: PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        orderBy: { id: "asc" },
        select: {
          id: true,
          hackatimeTokenEncrypted: true,
          lapseTokenEncrypted: true,
        },
      }),
    update: (id, data) => prisma.user.update({ where: { id }, data: data as never }),
  },
  {
    // Only the two providers this app links itself. Encrypting a NextAuth-owned
    // provider's tokens would break that provider's own session refresh.
    label: "Account.access_token / Account.refresh_token (hackatime, lapse)",
    fields: ["access_token", "refresh_token"],
    list: (cursor) =>
      prisma.account.findMany({
        take: PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        where: { provider: { in: ["hackatime", "lapse"] } },
        orderBy: { id: "asc" },
        select: { id: true, access_token: true, refresh_token: true },
      }),
    update: (id, data) => prisma.account.update({ where: { id }, data: data as never }),
  },
  {
    label: "PassportRecipient address and contact fields",
    fields: [
      "addressLine1",
      "addressLine2",
      "city",
      "stateProvince",
      "postalCode",
      "emergencyContact",
      "photoUrl",
    ],
    list: (cursor) =>
      prisma.passportRecipient.findMany({
        take: PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        orderBy: { id: "asc" },
        select: {
          id: true,
          addressLine1: true,
          addressLine2: true,
          city: true,
          stateProvince: true,
          postalCode: true,
          emergencyContact: true,
          photoUrl: true,
        },
      }),
    update: (id, data) =>
      prisma.passportRecipient.update({ where: { id }, data: data as never }),
  },
  {
    label: "PassportOrder.recipientToken",
    fields: ["recipientToken"],
    list: (cursor) =>
      prisma.passportOrder.findMany({
        take: PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        orderBy: { id: "asc" },
        select: { id: true, recipientToken: true },
      }),
    update: (id, data) =>
      prisma.passportOrder.update({ where: { id }, data: data as never }),
  },
];

let scanned = 0;
let rowsToTouch = 0;
let fieldsToWrite = 0;
let written = 0;
let failed = 0;
const byTarget = new Map<string, { rows: number; fields: number }>();
const failures: string[] = [];

function plaintextFields(row: Row, fields: readonly string[]): string[] {
  const out: string[] = [];
  for (const field of fields) {
    const value = row[field];
    if (typeof value !== "string" || value === "") continue;
    if (!isEncryptedEnvelope(value)) out.push(field);
  }
  return out;
}

async function scan(target: Target): Promise<void> {
  let cursor: string | undefined;
  let rows = 0;
  let fields = 0;
  for (;;) {
    const batch = await target.list(cursor);
    if (batch.length === 0) break;
    scanned += batch.length;
    rows += batch.length;

    for (const row of batch) {
      const plaintext = plaintextFields(row, target.fields);
      if (plaintext.length === 0) continue;
      rowsToTouch++;
      fieldsToWrite += plaintext.length;
      fields += plaintext.length;
      if (!apply) continue;

      const data: Record<string, string> = {};
      for (const field of plaintext) {
        data[field] = (await encryptIfPlaintext(row[field])) as string;
      }
      try {
        await target.update(row.id, data);
        written++;
      } catch (e) {
        failed++;
        if (failures.length < 20) {
          failures.push(`${target.label} ${row.id}: ${(e as Error).message.slice(0, 160)}`);
        }
      }
    }

    cursor = batch[batch.length - 1]!.id;
    if (batch.length < PAGE) break;
  }
  byTarget.set(target.label, { rows, fields });
}

try {
  if (!apply) {
    console.log(
      "backfill-encryption-envelopes: DRY RUN. No row was changed. Re-run with --apply to rewrite.",
    );
  }

  for (const target of targets) {
    await scan(target);
  }

  console.log(`backfill-encryption-envelopes: scanned ${scanned} row(s) across 4 models`);
  console.log(
    `backfill-encryption-envelopes: ${rowsToTouch} row(s) hold at least one plaintext value, ` +
      `${fieldsToWrite} value(s) in total`,
  );
  for (const [label, counts] of byTarget.entries()) {
    console.log(`  ${counts.fields.toString().padStart(5)} plaintext  (${counts.rows} rows)  ${label}`);
  }
  console.log(
    "backfill-encryption-envelopes: note: User identity fields (name, address) are NOT " +
      "touched here. Run `bun scripts/backfill-user-pii.ts` for those.",
  );
  console.log(
    "backfill-encryption-envelopes: note: PassportRecipient.dateOfBirth is a DateTime " +
      "column and is still cleartext by design.",
  );

  if (apply) {
    console.log(`backfill-encryption-envelopes: rewrote ${written} row(s), ${failed} failed`);
    if (failed > 0) {
      for (const f of failures) console.error(`  ${f}`);
      console.error(
        `backfill-encryption-envelopes: ${failed} row(s) did not write. Re-run to retry them; ` +
          `already-encrypted values are skipped, so a re-run only touches what is left.`,
      );
      process.exitCode = 1;
    }
  } else {
    console.log("backfill-encryption-envelopes: nothing was written.");
    if (fieldsToWrite > 0) {
      console.log(
        "backfill-encryption-envelopes: those rows are what Sentry is reporting as " +
          "pii_legacy_plaintext_read. Their Hackatime and Lapse links cannot be read until they are rewritten.",
      );
    }
  }
} finally {
  await prisma.$disconnect();
}
