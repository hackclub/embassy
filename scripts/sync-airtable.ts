#!/usr/bin/env bun
// usage: bun run sync:airtable [<table>]   (no arg = all tables)

import {
  enabledMirrorTables,
  mirrorPiiEnabled,
  syncMirrorTable,
  type TableSyncResult,
} from "../lib/airtable-sync";
import { isAirtableConfigured } from "../lib/airtable";
import { prisma } from "../lib/prisma";

const arg = process.argv[2];

// Column names and counts only. Never echo a mirrored value.
function status(r: TableSyncResult): string {
  if (r.error) return `ERROR ${r.error}`;
  const parts = [`+${r.created} ~${r.updated} -${r.deleted} =${r.unchanged}`];
  if (r.clearedPiiCells) parts.push(`cleared ${r.clearedPiiCells} PII cell(s)`);
  if (r.piiClearUnavailable) parts.push("PII columns unreadable — not verified clean");
  return parts.join("  ");
}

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

  // Say what this run is actually doing before it does it. An operator who
  // cannot tell whether PII is being mirrored cannot tell whether a base is
  // safe, and "we added transparency" is worth nothing if the transparency is
  // not on the screen where the sync is run.
  const pii = mirrorPiiEnabled();
  console.log(
    pii
      ? "PII mirroring: ON — name/email/handle columns are being written to the base."
      : "PII mirroring: off — PII columns are withheld and any value this run can see in them is blanked.",
  );
  if (!pii) {
    console.log(
      "  This reduces the base. It cannot recall values already read, exported or synced out of Airtable," +
        " and Airtable keeps its own cell history. Run with no table argument to cover every table.",
    );
  }

  const results: TableSyncResult[] = [];
  for (const cfg of targets) {
    const r = await syncMirrorTable(cfg);
    results.push(r);
    console.log(`${r.table.padEnd(20)} ${status(r)}`);
  }

  const failed = results.filter((r) => r.error);
  const unverified = results.filter((r) => r.piiClearUnavailable).map((r) => r.table);
  if (unverified.length > 0) {
    console.error(
      `\nCould not read the withheld columns on: ${unverified.join(", ")}.` +
        "\nAirtable rejected the column names, so this run cannot tell whether those cells hold PII." +
        "\nCheck them by hand in the base — do not read this as \"clean\".",
    );
  }

  await prisma.$disconnect();
  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
