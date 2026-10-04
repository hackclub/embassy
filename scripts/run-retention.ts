#!/usr/bin/env bun
// usage:
//   bun run retention            (dry run — the default; deletes nothing)
//   bun run retention --apply    (actually purge)
//
// Dry run by default because every delete here is irreversible and there is no
// archive: a mistyped RETENTION_*_MONTHS used to be able to empty the audit
// trail in one scheduled run. Preview first, then commit with --apply.

import { previewRetentionPurge, runRetentionPurge } from "../lib/services/retention";
import { prisma } from "../lib/prisma";

// Reject anything unrecognised rather than ignore it: a typo like `--aplly`
// must not read as "no --apply" and quietly do nothing on the one path that
// does mutate. Only --apply is accepted.
const args = process.argv.slice(2);
const unknown = args.filter((arg) => arg !== "--apply");
if (unknown.length > 0) {
  console.error(
    `retention: unknown argument(s): ${unknown.join(", ")}\n` +
      `usage: bun run retention            (dry run, deletes nothing)\n` +
      `       bun run retention --apply    (purge)`,
  );
  process.exit(2);
}

const apply = args.includes("--apply");

try {
  if (!apply) {
    // Printed before the first query so the banner is on the record even if the
    // database is unreachable and the run aborts: nothing was deleted.
    console.log("retention: DRY RUN — nothing was deleted. Re-run with --apply to purge.");
    const plan = await previewRetentionPurge();
    console.log(
      `retention: cutoffs — auditLog before ${plan.auditCutoff.toISOString()}, ` +
        `emailDelivery before ${plan.emailCutoff.toISOString()}, ` +
        `recipient PII before ${plan.shipCutoff.toISOString()}`,
    );
    console.log(`retention: would delete ${plan.auditEligible} audit rows`);
    console.log(`retention: would delete ${plan.emailEligible} email rows`);
    console.log(
      `retention: would scrub recipient PII on up to ${plan.scrubEligibleOrders} terminal orders ` +
        `(upper bound — the scrub also covers recipient/shipment rows for orders past the cutoff)`,
    );
  } else {
    const r = await runRetentionPurge();
    console.log(
      `retention: ${r.auditPurged} audit rows purged, ${r.emailPurged} email rows purged, ${r.recipientPiiScrubbed} shipped orders scrubbed`,
    );
  }
} finally {
  await prisma.$disconnect();
}