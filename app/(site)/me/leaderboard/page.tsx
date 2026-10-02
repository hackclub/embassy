import { getCurrentUserWithRole } from "@/lib/org";
import MeTabs from "../MeTabs";
import { getStreakLeaderboard, type StreakLeaderboardEntry } from "@/lib/services/streak-leaderboard.service";
import { getLatestPublished } from "@/lib/services/raffle.service";
import { STREAK_DAY_SECONDS } from "@/lib/daily-streak";

const MEDALS = ["🥇", "🥈", "🥉"];

function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return "<1m";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

function RankCell({ rank }: { rank: number }) {
  if (rank <= 3) {
    return (
      <span
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center text-xl"
      >
        {MEDALS[rank - 1]}
      </span>
    );
  }
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center text-sm font-extrabold text-pix-ink/45">
      {rank}
    </span>
  );
}

function Avatar({ name, image }: { name: string; image: string | null }) {
  if (image) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={image}
        alt=""
        width={40}
        height={40}
        className="h-10 w-10 shrink-0 border-2 border-pix-ink/30 bg-pix-ink/10 object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center border-2 border-pix-purple bg-pix-purple/20 font-inconsolata text-xs font-bold text-pix-ink"
    >
      {initials(name)}
    </span>
  );
}

function Row({
  entry,
  isYou,
}: {
  entry: StreakLeaderboardEntry;
  isYou: boolean;
}) {
  const streak = entry.current;
  return (
    <li
      className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${
        isYou ? "border-l-4 border-pix-yellow bg-pix-yellow/10" : "border-l-4 border-transparent"
      }`}
    >
      <span className="w-9 shrink-0 text-center">
        <RankCell rank={entry.rank} />
      </span>
      <Avatar name={entry.name} image={entry.image} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-bold leading-tight">
          <span className="truncate">{entry.name}</span>
          {isYou && <span className="pix-tag border-pix-yellow text-pix-yellow">You</span>}
        </p>
        <p className="font-inconsolata text-xs uppercase tracking-wide text-pix-ink/45">
          {streak} day{streak === 1 ? "" : "s"} in a row
          {entry.longest > streak ? ` · best ${entry.longest}` : ""}
        </p>
      </div>
      <p className="shrink-0 font-inconsolata text-sm font-bold tabular-nums text-pix-ink">
        {streak}🔥
      </p>
      <p className="shrink-0 font-inconsolata text-sm tabular-nums text-pix-ink/60">
        {formatDuration(entry.totalSeconds)}
      </p>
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
        <div className="mb-6 border-2 border-pix-yellow bg-pix-yellow/10 px-4 py-3">
          <p className="font-inconsolata text-sm font-bold uppercase tracking-wide">
            🏆 Raffle winner: {latestWinner.winnerName}
          </p>
          <p className="text-sm text-black/70">
            Won with a {latestWinner.winnerTickets}-day streak · drawn{" "}
            {latestWinner.publishedAt.toLocaleDateString("en-US", {
              year: "numeric",
              month: "short",
              day: "numeric",
            })}
          </p>
        </div>
      )}

      {you && (
        <p className="mb-6 font-inconsolata text-sm font-bold uppercase tracking-wide text-[#00703c]">
          {you.current === 0
            ? `No active streak — journal ${STREAK_DAY_SECONDS / 3600}h today to start one`
            : `You're on a ${you.current} day streak · best ${you.longest}`}
        </p>
      )}

      {entries.length === 0 ? null : (
        <ol className="pix-card divide-y divide-pix-ink/10" role="list">
          {entries.map((entry) => (
            <Row
              key={entry.userId}
              entry={entry}
              isYou={entry.userId === user.id}
            />
          ))}
        </ol>
      )}
    </>
  );
}
