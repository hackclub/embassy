#!/usr/bin/env bun
// usage: bun run retention   (cron; data-minimisation sweep — see security.md #7)

import { runRetentionPurge } from "../lib/services/retention";
import { prisma } from "../lib/prisma";

const r = await runRetentionPurge();
console.log(
  `retention: ${r.auditPurged} audit rows purged, ${r.emailPurged} email rows purged, ${r.recipientPiiScrubbed} shipped orders scrubbed`,
);
await prisma.$disconnect();
