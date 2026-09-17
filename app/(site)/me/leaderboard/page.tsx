import Link from "next/link";
import { getCurrentUserWithRole } from "@/lib/org";
import MeTabs from "../MeTabs";
import PixelButton from "../skin/PixelButton";
import {
  getLeaderboard,
  type LeaderboardBucket,
  type LeaderboardEntry,
} from "@/lib/services/leaderboard.service";

const MEDALS = ["🥇", "🥈", "🥉"];

function bucketLink(bucket: LeaderboardBucket): string {
  return bucket === "weekly" ? "/me/leaderboard?bucket=weekly" : "/me/leaderboard";
}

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
  entry: LeaderboardEntry;
  isYou: boolean;
}) {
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
          {entry.projectCount} {entry.projectCount === 1 ? "project" : "projects"}
        </p>
      </div>
      <p className="shrink-0 font-inconsolata text-sm font-bold tabular-nums text-pix-ink">
        {formatDuration(entry.seconds)}
      </p>
    </li>
  );
}

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ bucket?: string }>;
}) {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  const { bucket } = await searchParams;
  const activeBucket: LeaderboardBucket = bucket === "weekly" ? "weekly" : "all";

  const entries = await getLeaderboard(activeBucket);

  const buckets: { value: LeaderboardBucket; label: string }[] = [
    { value: "all", label: "All time" },
    { value: "weekly", label: "This week" },
  ];

  return (
    <>
      <MeTabs tone="cream" />
      <div className="mb-6">
        <h1 className="font-pixel-hackers text-3xl leading-tight text-black sm:text-4xl">
          Leaderboard
        </h1>
        <p className="mt-2 text-sm text-black/60">
          Code time tracked on Hackatime for your accepted submissions.
        </p>
      </div>

      <div
        role="group"
        aria-label="Leaderboard time period"
        className="mb-6 inline-flex border-2 border-black/25"
      >
        {buckets.map((b) => {
          const active = b.value === activeBucket;
          return (
            <Link
              key={b.value}
              href={bucketLink(b.value)}
              aria-current={active ? "page" : undefined}
              className={`px-4 py-2 text-sm no-underline ${
                active
                  ? "bg-pix-yellow font-bold text-pix-void"
                  : "font-inconsolata font-bold uppercase text-black/60 hover:bg-black/10 hover:text-black"
              }`}
            >
              {b.label}
            </Link>
          );
        })}
      </div>

      {entries.length === 0 ? (
        <div className="border-2 border-dashed border-black/25 bg-white/60 px-4 py-12 text-center">
          <p className="mx-auto mb-5 max-w-md text-black/60">
            No accepted submissions yet. Submit your project and link Hackatime
            to start climbing the board.
          </p>
          <span className="me-primary-actions inline-flex">
            <PixelButton href="/me">go to projects</PixelButton>
          </span>
        </div>
      ) : (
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