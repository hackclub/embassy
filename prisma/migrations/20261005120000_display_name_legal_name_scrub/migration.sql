-- Scrub legal names out of `displayName`.
--
-- 20261001120000_raffle_draw_display_name backfilled `displayName` from `name`,
-- on the assumption that `name` is only ever a community handle. `name` is in
-- fact the HCA OIDC `name` claim and does hold legal names (see the comment on
-- User.name in schema.prisma). Those values then rendered on /me/leaderboard,
-- which every signed-in maker can read, and were frozen into RaffleDraw.entries
-- as an immutable historical snapshot.
--
-- auth.ts no longer falls back to the `name` claim for `displayName`; it takes
-- only the HCA Slack handle (`identity.display_name`). This removes the values
-- that earlier backfill and sign-in refresh put there.
--
-- Clearing only where the two columns are identical keeps every genuine Slack
-- handle: a real handle differs from the legal name, so it survives. A maker
-- with no handle is left with a null displayName and renders as "Anonymous",
-- which is the correct outcome for someone who never chose a public name.
UPDATE "User"
SET "displayName" = NULL
WHERE "displayName" IS NOT NULL
  AND "name" IS NOT NULL
  AND "displayName" = "name";

-- RaffleDraw freezes `displayName` into `entries` and `winnerName` so history
-- cannot be rewritten by a later rename. Draws taken between the backfill above
-- and the auth.ts fix therefore froze legal names, and the admin raffle review
-- page renders both to ADMINs. Same test as above: rewrite an entry only where
-- the frozen name is exactly the user's legal name.
UPDATE "RaffleDraw" d
SET "entries" = (
  SELECT COALESCE(
    jsonb_agg(
      CASE
        WHEN EXISTS (
          SELECT 1 FROM "User" u
          WHERE u.id = (e ->> 'userId')
            AND u.name IS NOT NULL
            AND u.name = (e ->> 'name')
        )
        THEN jsonb_set(e, '{name}', '"Anonymous"'::jsonb, true)
        ELSE e
      END
    ),
    '[]'::jsonb
  )
  FROM jsonb_array_elements(d."entries") AS e
)
WHERE jsonb_typeof(d."entries") = 'array'
  AND jsonb_array_length(d."entries") > 0;

UPDATE "RaffleDraw" d
SET "winnerName" = 'Anonymous'
WHERE EXISTS (
  SELECT 1 FROM "User" u
  WHERE u.id = d."winnerId"
    AND u.name IS NOT NULL
    AND d."winnerName" = u.name
);

-- Known residual: `winnerName` on a draw whose `winnerId` was cleared
-- (RaffleDraw.winnerId is ON DELETE SET NULL, so this only happens if the
-- winning account was deleted) cannot be matched against User.name and is left
-- as-is. Scrubbing those blind would also wipe genuine handles for anonymous
-- winners, which is the wrong trade without a way to tell them apart.
