#!/usr/bin/env bun

import { redis } from "../lib/redis";

const args = process.argv.slice(2);
const unknown = args.filter((a) => a !== "--apply");
if (unknown.length > 0) {
  console.error(
    `revoke-all-sessions: unknown argument(s): ${unknown.join(", ")}\n` +
      `usage: bun scripts/revoke-all-sessions.ts           (dry run, nothing changes)\n` +
      `       bun scripts/revoke-all-sessions.ts --apply   (sign everybody out)`,
  );
  process.exit(2);
}
const apply = args.includes("--apply");

const EPOCH_KEY = "auth:epoch";
const REVOKED_PREFIX = "auth:revoked:";
const JWT_MAX_AGE_DAYS = 30;
const EPOCH_TTL_SECONDS = JWT_MAX_AGE_DAYS * 24 * 60 * 60;

async function readEpoch(): Promise<number> {
  const raw = await redis.get(EPOCH_KEY);
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function label(seconds: number): string {
  if (!seconds) return "never set, so no session has been revoked this way";
  return new Date(seconds * 1000).toISOString();
}

try {
  const before = await readEpoch();
  const now = Math.floor(Date.now() / 1000);
  const revokedKeys = await redis.keys(`${REVOKED_PREFIX}*`);

  console.log(`revoke-all-sessions: ${apply ? "APPLYING" : "DRY RUN, nothing changed"}`);
  console.log(`  current epoch : ${before} (${label(before)})`);
  console.log(`  new epoch     : ${now} (${new Date(now * 1000).toISOString()})`);
  console.log(`  individually revoked sessions already in redis: ${revokedKeys.length}`);
  console.log(
    "  this signs out every signed in maker and organiser on every device, not just" +
      " one. Anyone mid submission will be returned to sign in when they next make a" +
      " request.",
  );

  if (!apply) {
    console.log("revoke-all-sessions: nothing was written. Re-run with --apply to do it.");
    await redis.quit?.();
    process.exit(0);
  }

  if (before >= now) {
    console.error(
      `revoke-all-sessions: the current epoch (${before}) is already at or ahead of` +
        ` now (${now}). Refusing to move it backwards, which would un-revoke sessions.`,
    );
    await redis.quit?.();
    process.exit(1);
  }

  // Written with an expiry so the key cannot outlive the longest lived token it
  // affects. A token issued after this point is newer than the epoch and passes.
  await redis.set(EPOCH_KEY, String(now), "EX", EPOCH_TTL_SECONDS);
  const stored = await readEpoch();
  if (stored !== now) {
    console.error(
      `revoke-all-sessions: wrote ${now} but read back ${stored}. Not reporting success.`,
    );
    await redis.quit?.();
    process.exit(1);
  }
  console.log(
    `revoke-all-sessions: epoch is now ${stored}. Every token issued before` +
      ` ${new Date(stored * 1000).toISOString()} is rejected on its next request.`,
  );
} catch (e) {
  console.error(`revoke-all-sessions: failed: ${e instanceof Error ? e.message : String(e)}`);
  console.error("  Nothing was changed. Sessions are still valid.");
  process.exit(1);
} finally {
  await redis.quit?.().catch(() => undefined);
}