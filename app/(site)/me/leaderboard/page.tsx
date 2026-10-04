import { getCurrentUserWithRole } from "@/lib/org";
import MeTabs from "../MeTabs";
import { getStreakLeaderboard, type StreakLeaderboardEntry } from "@/lib/services/streak-leaderboard.service";
import { getLatestPublished } from "@/lib/services/raffle.service";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";
import { avatarProxyUrl } from "@/lib/avatar";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

function Avatar({
  name,
  image,
  userId,
}: {
  name: string;
  image: string | null;
  userId: string;
}) {
  if (image) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        // Same-origin and immutably cacheable, so a hard reload paints these
        // from the browser cache instead of twenty Slack CDN round trips.
        src={avatarProxyUrl(userId, image)}
        alt=""
        width={40}
        height={40}
        decoding="async"
        className="h-10 w-10 shrink-0 rounded-full bg-black/10 object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-pix-purple bg-pix-purple/20 font-inconsolata text-xs font-bold text-pix-purple"
    >
      {initials(name)}
    </span>
  );
}

function Row({
  entry,
}: {
  entry: StreakLeaderboardEntry;
}) {
  return (
    <li className="flex items-center gap-3 px-1 py-2">
      <span className="w-8 shrink-0 text-center font-inconsolata text-sm tabular-nums text-black/50">
        {entry.rank}
      </span>
      <Avatar name={entry.name} image={entry.image} userId={entry.userId} />
      <span className="min-w-0 flex-1 truncate text-sm font-bold text-black">
        {entry.name}
      </span>
    </li>
  );
}

export default async function LeaderboardPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  // These are independent reads; the raffle draws have no bearing on the
  // leaderboard query. `getPublishedHistory` was previously awaited here and
  // the result never rendered, so it was a wasted round trip on every view.
  const [entries, latestWinner] = await Promise.all([
    getStreakLeaderboard(),
    getLatestPublished(),
  ]);
  const you = entries.find((e) => e.userId === user.id);

  // The winner's actual streak, so a zero-streak win does not read as a
  // 1-day streak. Draws stored before the streak was recorded fall back to
  // the ticket count.
  let winnerStreak: number | null = null;
  if (latestWinner?.winnerId && Array.isArray(latestWinner.entries)) {
    for (const record of latestWinner.entries) {
      if (
        typeof record === "object" &&
        record !== null &&
        (record as { userId?: unknown }).userId === latestWinner.winnerId &&
        typeof (record as { streak?: unknown }).streak === "number"
      ) {
        winnerStreak = (record as { streak: number }).streak;
        break;
      }
    }
  }

  return (
    <>
      <MeTabs tone="cream" />
      <div className="mb-6">
        <h1 className="font-pixel-hackers text-3xl leading-tight text-black sm:text-4xl">
          Leaderboard
        </h1>
        <p className="mt-2 text-sm text-black/60">
          Journal at least {STREAK_DAY_SECONDS / 3600}h a day to keep your streak
          alive. Consecutive days, most recent first.
        </p>
      </div>

      {latestWinner && latestWinner.publishedAt && (
        <div className="mb-6">
          <p className="text-sm text-black">
            <span className="text-black/50">Raffle winner · </span>
            <strong>{latestWinner.winnerName}</strong>
          </p>
          <p className="mt-1 font-inconsolata text-xs tabular-nums text-black/50">
            {winnerStreak === 0 ? (
              <>no active streak</>
            ) : (
              <>{latestWinner.winnerTickets}-day streak</>
            )}
            {" · "}
            {latestWinner.publishedAt.toLocaleDateString("en-US", {
              year: "numeric",
              month: "short",
              day: "numeric",
            })}
          </p>
        </div>
      )}

      {you && you.current > 0 && (
        <p className="mb-6 font-inconsolata text-sm font-bold uppercase tracking-wide text-[#00703c]">
          {`You're on a ${you.current} day streak · best ${you.longest}`}
        </p>
      )}

      {entries.length === 0 ? null : (
        <ol role="list" className="mb-10">
          {entries.map((entry) => (
            <Row key={entry.userId} entry={entry} />
          ))}
        </ol>
      )}
    </>
  );
}
