#!/usr/bin/env bun
// usage: bun run push:unified <submissionId>

import { pushFinalSubmission, isUnifiedEnabled } from "../lib/unified";
import { prisma } from "../lib/prisma";

const submissionId = process.argv[2];
if (!submissionId) {
  console.error("usage: bun run push:unified <submissionId>");
  process.exit(1);
}
if (!isUnifiedEnabled()) {
  console.error("Unified handoff is not configured (FEATURE_UNIFIED / UNIFIED_AIRTABLE_API_KEY / UNIFIED_AIRTABLE_BASE_ID).");
  process.exit(1);
}

const result = await pushFinalSubmission(submissionId);
console.log(JSON.stringify(result));
await prisma.$disconnect();
process.exit(result.ok ? 0 : 1);
