import { Suspense, type ReactNode } from "react";
import { unstable_cache } from "next/cache";
import { getCurrentUserWithRole } from "@/lib/org";
import { getLinkedAccount } from "@/lib/hackatime";
import {
  chaseFor,
  getOwnDays,
  getStreakBoard,
  type BoardStanding,
  type StreakBoard,
} from "@/lib/services/streak-leaderboard.service";
import { getLatestPublished } from "@/lib/services/raffle.service";
import { LEADERBOARD_TAG } from "@/lib/constants";
import { publicHandles } from "@/lib/profile/publicHandles";
import { avatarProxyUrl, resolveAvatarSource } from "@/lib/avatar";
import { secondsUntilUtcMidnight } from "@/lib/streak-progress";
import pixel from "@/app/components/pixel/pixel.module.css";
import LeaderboardAvatar from "./LeaderboardAvatar";
import BoardRow from "./BoardRow";
import Skyline from "./Skyline";
import TopThree from "./TopThree";
import type { Maker } from "./skylineLayout";
import TimeLeft from "./TimeLeft";
import YouDock from "./YouDock";
import BuyFreezeButton from "./BuyFreezeButton";
import liveTodaySeconds from "./today";
import { YOUR_PLACE, minutesToGo } from "./boardText";
import {
  STREAK_FREEZE_COST,
  activeFreezeSet,
  ensureFreeFreeze,
} from "@/lib/services/streak-freeze.service";
import { getBalance } from "@/lib/services/credits.service";
import styles from "./board.module.css";
import MeNav from "../MeNav";
import MeHeader from "../MeHeader";

const getCachedBoard = unstable_cache(getStreakBoard, ["streak-board-v4"], {
  tags: [LEADERBOARD_TAG],
  revalidate: 300,
});

type Own = {
  days: string;
  todaySeconds: number;
  linked: boolean;
};

const panel = `${pixel.stepSmall} bg-[color-mix(in_srgb,var(--silhouette)_4%,var(--panel))] px-[18px] py-4`;

async function loadOwn(userId: string): Promise<Own> {
  const [stored, account] = await Promise.all([
    getOwnDays(userId),
    getLinkedAccount(userId),
  ]);
  const live = account
    ? await liveTodaySeconds(userId, account.accessToken)
    : null;
  return {
    days: stored.days,
    todaySeconds: Math.max(stored.todaySeconds, live ?? 0),
    linked: account !== null,
  };
}

// what is needed now, the one line under your name
async function Need({
  own,
  board,
  userId,
}: {
  own: Promise<Own>;
  board: StreakBoard;
  userId: string;
}) {
  const { days, todaySeconds, linked } = await own;
  const onBoard = board.everyone.some((row) => row.userId === userId);
  if (!linked && !onBoard && !/[cf]/.test(days)) {
    return (
      <a
        href="/api/hackatime/authorize"
        className={`${pixel.stepSmall} inline-block bg-strong px-2.5 py-0.5 text-xs font-medium text-on-strong`}
      >
        Link Hackatime
      </a>
    );
  }

  const toGo = minutesToGo(todaySeconds, days);
  let text = "today done";
  if (toGo !== null) {
    text = `${toGo}m to go today`;
  } else {
    const chase = chaseFor(board.everyone, userId);
    if (chase?.kind === "top") text = "top of the board";
    else if (chase) {
      const above = board.everyone.find((row) => row.userId === chase.userId);
      // past the listed ones only a public profile gives a name
      const name =
        board.entries.find((entry) => entry.userId === chase.userId)?.name ??
        above?.handle ??
        `place ${above?.rank}`;
      text =
        chase.kind === "level"
          ? `level with ${name}`
          : `${chase.days} ${chase.days === 1 ? "day" : "days"} behind ${name}`;
    }
  }
  return (
    <span className="block truncate text-xs leading-tight tabular-nums">
      {text}
    </span>
  );
}

function OwnRow({
  place,
  need,
  avatar,
  handle,
}: {
  handle?: string;
  place: BoardStanding | undefined;
  need: ReactNode;
  avatar: ReactNode;
}) {
  return (
    <BoardRow
      rank={place?.rank ?? null}
      move={place?.move}
      avatar={avatar}
      name="You"
      note={need}
      handle={handle}
      current={place?.current ?? 0}
      isYou
      pinned
    />
  );
}

function Face({ name, src }: { name: string; src: string | null }) {
  return <LeaderboardAvatar name={name} src={src} sizeClass="size-[26px]" />;
}

function pictureOf(who: {
  userId: string;
  slackId: string | null;
  image: string | null;
}): string | null {
  return who.image
    ? avatarProxyUrl(who.slackId ?? who.userId, who.image)
    : null;
}

export default async function LeaderboardPage() {
  const user = await getCurrentUserWithRole();
  if (!user) return null;

  await ensureFreeFreeze(user.id);

  const [board, latestWinner, balance, frozen, handles] = await Promise.all([
    getCachedBoard(),
    getLatestPublished(),
    getBalance(user.id),
    activeFreezeSet([user.id]),
    // yours is asked apart from the board, which may not list you
    publicHandles([user.id]),
  ]);
  const ownHandle = handles.get(user.id);
  const { entries } = board;
  const own = loadOwn(user.id);
  const place = board.everyone.find((row) => row.userId === user.id);
  const at = entries.findIndex((entry) => entry.userId === user.id);
  const onPodium = at >= 0 && at < 3;
  // the local bypass user carries no slack id
  const slackId = "slackId" in user ? (user.slackId ?? null) : null;
  const yourPicture = pictureOf({
    userId: user.id,
    slackId,
    image: resolveAvatarSource({ image: user.image ?? null, slackId }),
  });
  const listed = new Map(entries.map((entry) => [entry.userId, entry]));
  const makers: Maker[] = board.everyone.map((row) => {
    const entry = listed.get(row.userId);
    const you = row.userId === user.id;
    return {
      name: you ? "You" : (entry?.name ?? row.handle ?? null),
      face: you || entry !== undefined,
      src: entry ? pictureOf(entry) : you ? yourPicture : null,
      place: row.rank,
      current: row.current,
      you,
    };
  });
  const need = (
    <Suspense fallback={null}>
      <Need own={own} board={board} userId={user.id} />
    </Suspense>
  );

  return (
    <>
      <MeHeader
        title="Leaderboard"
        subtitle={<TimeLeft seconds={secondsUntilUtcMidnight(new Date())} />}
      >
        <BuyFreezeButton
          cost={STREAK_FREEZE_COST}
          hasFreeze={frozen.has(user.id)}
          balance={balance}
        />
      </MeHeader>

      <MeNav />

      <div
        className={`grid gap-6 font-polysans text-govuk-black lg:items-start dark:text-white ${
          latestWinner?.publishedAt ? "lg:grid-cols-[minmax(0,1fr)_260px]" : ""
        }`}
      >
        <div className="min-w-0">
          {entries.length === 0 ? (
            <section className={panel}>
              <h2 className="text-base font-medium leading-tight">
                No live streaks right now
              </h2>
              <p className="mt-2 text-sm">1h of coding in a day starts one.</p>
            </section>
          ) : (
            <section aria-label="Streak leaderboard">
              <Skyline makers={makers}>
                <TopThree
                  entries={entries.slice(0, 3)}
                  viewerId={user.id}
                  viewerHandle={ownHandle}
                />
              </Skyline>
              {onPodium && (
                <div id={YOUR_PLACE} className="mt-2 text-center">
                  {need}
                </div>
              )}
              {entries.length > 3 && (
                <ol
                  role="list"
                  start={4}
                  className={`${styles.list} mt-2.5 list-none`}
                >
                  {entries.slice(3).map((entry) => {
                    const isYou = entry.userId === user.id;
                    const name = isYou ? "You" : entry.name;
                    return (
                      <li
                        key={entry.userId}
                        id={isYou ? YOUR_PLACE : undefined}
                      >
                        <BoardRow
                          rank={entry.rank}
                          move={entry.move}
                          avatar={
                            <Face name={entry.name} src={pictureOf(entry)} />
                          }
                          name={name}
                          note={isYou ? need : undefined}
                          current={entry.current}
                          isYou={isYou}
                          handle={isYou ? ownHandle : entry.handle}
                        />
                      </li>
                    );
                  })}
                </ol>
              )}
              {/* the places that are only columns above, in words */}
              {board.everyone.length > entries.length && (
                <ol className="sr-only">
                  {board.everyone.slice(entries.length).map((row, i) => (
                    // a key reaches the browser, so never a maker's id
                    <li key={i}>
                      place {row.rank},{" "}
                      {row.userId === user.id
                        ? "you, "
                        : row.handle
                          ? `${row.handle}, `
                          : ""}
                      {row.current} {row.current === 1 ? "day" : "days"}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
        </div>

        {latestWinner && latestWinner.publishedAt && (
          <aside className={`${panel} min-w-0 lg:self-start`}>
            <h2 className="font-departure text-[11px] text-govuk-text-muted">
              raffle winner
            </h2>
            <p className="truncate text-[15px] font-semibold leading-snug">
              {latestWinner.winnerName}
            </p>
            <p className="mt-1 font-departure text-[11px] text-govuk-text-muted tabular-nums">
              {latestWinner.winnerTickets} days
              {" · "}
              {latestWinner.publishedAt.toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                timeZone: "UTC",
              })}
            </p>
          </aside>
        )}
      </div>

      {!onPodium && (
        <YouDock inList={at >= 0} beside={Boolean(latestWinner?.publishedAt)}>
          <OwnRow
            place={place}
            need={need}
            handle={ownHandle}
            avatar={<Face name="You" src={yourPicture} />}
          />
        </YouDock>
      )}
    </>
  );
}
