#!/usr/bin/env bun
// usage: bun run sync:airtable [<table>]   (no arg = all tables)

import { enabledMirrorTables, syncMirrorTable, type TableSyncResult } from "../lib/airtable-sync";
import { isAirtableConfigured } from "../lib/airtable";
import { prisma } from "../lib/prisma";

const arg = process.argv[2];

async function main() {
  if (!isAirtableConfigured()) {
    console.error("Airtable is not configured (FEATURE_AIRTABLE / AIRTABLE_API_KEY / AIRTABLE_BASE_ID).");
    process.exit(1);
  }

  const tables = enabledMirrorTables();
  const targets = arg ? tables.filter((t) => t.table.toLowerCase() === arg.toLowerCase()) : tables;
  if (targets.length === 0) {
    console.error(`Unknown mirror table "${arg}". Known: ${tables.map((t) => t.table).join(", ")}`);
    process.exit(1);
  }

  const results: TableSyncResult[] = [];
  for (const cfg of targets) {
    const r = await syncMirrorTable(cfg);
    results.push(r);
    const status = r.error ? `ERROR ${r.error}` : `+${r.created} ~${r.updated} -${r.deleted} =${r.unchanged}`;
    console.log(`${r.table.padEnd(20)} ${status}`);
  }

  const failed = results.filter((r) => r.error);
  await prisma.$disconnect();
  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
