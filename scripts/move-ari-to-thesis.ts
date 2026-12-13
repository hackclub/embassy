#!/usr/bin/env bun

import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { moveAriPendingToThesis } from "../lib/review-move";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = limitArg ? Number(limitArg.slice("--limit=".length)) : undefined;
const ids = args
  .filter((arg) => arg.startsWith("--id="))
  .map((arg) => arg.slice("--id=".length));

if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
  console.error("move: --limit needs a positive whole number");
  process.exit(2);
}

const result = await moveAriPendingToThesis({ apply, limit, ids });
let exitCode = 0;
if (!result.ok) {
  console.error(`move: ${result.error}`);
  exitCode = 1;
} else {
  console.log(
    result.apply
      ? "move: APPLYING, withdrawing from Ari and sending to Thesis"
      : "move: dry run, nothing is sent or changed. Pass --apply to move them",
  );
  for (const row of result.rows) {
    console.log(
      `move: ${row.id} ${row.action}${row.reason ? ` (${row.reason})` : ""}`,
    );
  }
  console.log(`move: ${JSON.stringify(result.counts)}`);
  if (result.counts.failed) exitCode = 1;
}

await prisma.$disconnect();
redis.disconnect();
process.exit(exitCode);
