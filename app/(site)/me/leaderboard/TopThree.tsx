import type { BoardEntry } from "@/lib/services/streak-leaderboard.service";
import { avatarProxyUrl } from "@/lib/avatar";
import LeaderboardAvatar from "./LeaderboardAvatar";
import MakerLink from "../MakerLink";

export default function TopThree({
  entries,
  viewerId,
  viewerHandle,
}: {
  entries: BoardEntry[];
  viewerId: string;
  viewerHandle?: string;
}) {
  return (
    <ol role="list" className="flex list-none items-end gap-5 sm:gap-10">
      {entries.map((entry, i) => (
        <li key={entry.userId} className="flex flex-col items-center">
          <span className="sr-only">Place {entry.rank}</span>
          <MakerLink
            handle={entry.userId === viewerId ? viewerHandle : entry.handle}
            className="flex flex-col items-center"
          >
            <LeaderboardAvatar
              name={entry.name}
              sizeClass={
                i === 0 ? "size-[52px] sm:size-16" : "size-10 sm:size-12"
              }
              src={
                entry.image
                  ? avatarProxyUrl(entry.slackId ?? entry.userId, entry.image)
                  : null
              }
            />
            <span className="mt-2 max-w-[88px] truncate text-sm font-semibold sm:max-w-[120px]">
              {entry.userId === viewerId ? "You" : entry.name}
            </span>
          </MakerLink>
          <span className="font-departure text-[11px] leading-4 text-govuk-text-muted tabular-nums">
            {entry.current} {entry.current === 1 ? "day" : "days"}
          </span>
        </li>
      ))}
    </ol>
  );
}
