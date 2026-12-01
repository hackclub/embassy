#!/usr/bin/env bun

import { previewRetentionPurge, runRetentionPurge } from "../lib/services/retention";
import { prisma } from "../lib/prisma";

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
    console.log("retention: DRY RUN. Nothing was deleted. Re-run with --apply to purge.");
    const plan = await previewRetentionPurge();
    console.log(
      `retention: cutoffs: auditLog before ${plan.auditCutoff.toISOString()}, ` +
        `emailDelivery before ${plan.emailCutoff.toISOString()}, ` +
        `recipient PII before ${plan.shipCutoff.toISOString()}, ` +
        `page views before ${plan.pageViewCutoff.toISOString()}`,
    );
    console.log(`retention: would delete ${plan.auditEligible} audit rows`);
    console.log(`retention: would delete ${plan.emailEligible} email rows`);
    console.log(`retention: would delete ${plan.pageViewsEligible} page view rows`);
    console.log(
      `retention: would scrub recipient PII on up to ${plan.scrubEligibleOrders} terminal orders ` +
        `(upper bound: the scrub also covers recipient/shipment rows for orders past the cutoff)`,
    );
  } else {
    const r = await runRetentionPurge();
    console.log(
      `retention: ${r.auditPurged} audit rows purged, ${r.emailPurged} email rows purged, ` +
        `${r.recipientPiiScrubbed} shipped orders scrubbed, ${r.pageViewsPurged} page views purged`,
    );
  }
} finally {
  await prisma.$disconnect();
}