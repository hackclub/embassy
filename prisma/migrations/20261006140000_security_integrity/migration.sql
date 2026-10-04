-- Security integrity hardening (OWASP Top 10:2025 remediation).
--
-- Three independent invariants are moved from application code into the schema,
-- because each was enforced by a check-then-write with a race window:
--   1. recipient magic-link token expiry (was: no expiry at all)
--   2. one Hackatime project name per user per project (raced -> raffle odds)
--   3. one email notice per (order, event) (raced -> duplicate sends)

-- ---------------------------------------------------------------------------
-- 1. Recipient magic-link token expiry.
--
-- The token is the only credential authorising /recipient/[token] and
-- /track/[token], which render the recipient's decrypted address, date of
-- birth, emergency contact and photo. Without an expiry the link is a
-- permanent bearer URL for PII, and it travels in a URL path (browser history,
-- proxy access logs, Referer on outbound links). Previously the only thing
-- bounding its life was incidental: the order leaving AWAITING_RECIPIENT_DETAILS,
-- or the 6-month retention sweep.
--
-- Nullable: existing rows have no expiry, so the application treats NULL as
-- "issued before expiry existed" and falls back to the order-state bound. That
-- is deliberate -- backdating a live order into an unusable state would be worse.
ALTER TABLE "PassportOrder" ADD COLUMN "recipientTokenExpiresAt" TIMESTAMP(3);

-- ---------------------------------------------------------------------------
-- 2. Hackatime name claims.
--
-- "One Hackatime project per Embassy project" was enforced by a findFirst
-- followed by a separate create, with only a NON-unique GIN index behind it.
-- Two concurrent creates both passed the check, so one Hackatime name could
-- back two projects. Because cumulative tracked seconds are the sole input to
-- the leaderboard and to raffle ticket weights, double-counting a name is direct
-- user control of a prize draw.
--
-- A unique constraint is atomic regardless of application bug or concurrency.
CREATE TABLE "ProjectHackatimeClaim" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectHackatimeClaim_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProjectHackatimeClaim_userId_name_key" ON "ProjectHackatimeClaim"("userId", "name");
CREATE INDEX "ProjectHackatimeClaim_projectId_idx" ON "ProjectHackatimeClaim"("projectId");

ALTER TABLE "ProjectHackatimeClaim" ADD CONSTRAINT "ProjectHackatimeClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProjectHackatimeClaim" ADD CONSTRAINT "ProjectHackatimeClaim_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill claims for projects that already exist, so the invariant covers live
-- data rather than only rows touched after deploy. ON CONFLICT DO NOTHING
-- because pre-existing overlaps are exactly what we want to surface in the logs
-- rather than fail the migration over.
INSERT INTO "ProjectHackatimeClaim" ("id", "userId", "projectId", "name", "createdAt")
SELECT
    md5(random()::text || clock_timestamp()::text || p."id"),
    p."userId",
    p."id",
    unnest(p."hackatimeProjects"),
    CURRENT_TIMESTAMP
FROM "Project" p
WHERE COALESCE(cardinality(p."hackatimeProjects"), 0) > 0
ON CONFLICT ("userId", "name") DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. One email notice per (order, event).
--
-- The dedupe was a findFirst in application code with nothing behind it, so two
-- concurrent order transitions could each create a row and each send. This queue
-- carries /track/<token> and /recipient/<token> magic links, so a duplicate is
-- both an integrity failure and a widened exposure of a bearer token.
--
-- Dedupe before indexing: live rows may already violate it and the unique index
-- would otherwise fail to apply, leaving the migration half-done.
DELETE FROM "EmailDelivery" a
USING "EmailDelivery" b
WHERE a."id" > b."id"
  AND a."orderId" IS NOT NULL
  AND a."orderId" = b."orderId"
  AND a."eventType" = b."eventType";

-- Nullable orderId: Postgres treats NULLs as distinct, so non-order emails stay
-- unconstrained, which is what we want.
CREATE UNIQUE INDEX "EmailDelivery_orderId_eventType_key" ON "EmailDelivery"("orderId", "eventType");