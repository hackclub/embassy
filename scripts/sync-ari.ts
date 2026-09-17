#!/usr/bin/env bun
// usage: bun run ari:sync   (cron fallback; heals submissions whose
// webhooks were missed. Webhooks remain the real-time path.)

import { prisma } from "../lib/prisma";
import { getAriClient, isAriEnabled } from "../lib/ari";

if (!isAriEnabled()) {
  console.log("ari sync: FEATURE_ARI off or credentials missing, nothing to do");
  await prisma.$disconnect();
  process.exit(0);
}

const client = getAriClient()!;
const open = await prisma.submission.findMany({
  where: { status: "SUBMITTED", ariSubmissionId: { not: null } },
  select: { id: true, ariSubmissionId: true, ariPhase: true },
  take: 100,
});

let updated = 0;
for (const s of open) {
  try {
    const status = await client.ships.status({ external_id: s.id });
    if (status.phase !== s.ariPhase) {
      await prisma.submission.update({
        where: { id: s.id },
        data: { ariPhase: status.phase, ariLastSyncAt: new Date() },
      });
      updated++;
      console.log(`ari sync: ${s.id} ${s.ariPhase} -> ${status.phase}`);
    }
  } catch (e) {
    console.error(`ari sync: ${s.id} failed:`, e instanceof Error ? e.message : e);
  }
}

console.log(`ari sync: checked ${open.length}, updated ${updated}`);
await prisma.$disconnect();
