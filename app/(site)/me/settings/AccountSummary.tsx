import { avatarProxyUrl } from "@/lib/avatar";
import LeaderboardAvatar from "../leaderboard/LeaderboardAvatar";

function StatusPill({ label, active }: { label: string; active: boolean }) {
  return (
    <li className="flex items-center justify-between gap-4 py-2 text-sm">
      <span>{label}</span>
      <span
        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
          active
            ? "bg-emerald-600/10 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300"
            : "bg-black/[0.05] text-govuk-text-muted dark:bg-white/10"
        }`}
      >
        {active ? "Linked" : "Not linked"}
      </span>
    </li>
  );
}

export default function AccountSummary({
  userId,
  name,
  image,
  slackId,
  email,
  hackatimeLinked,
}: {
  userId: string;
  name: string;
  image: string | null;
  slackId: string | null;
  email: string | null;
  hackatimeLinked: boolean;
}) {
  return (
    <>
      <div className="flex items-center gap-4">
        <LeaderboardAvatar
          name={name}
          src={image ? avatarProxyUrl(slackId ?? userId, image) : null}
        />
        <div className="min-w-0">
          <p className="truncate text-base font-medium">
            {name || "Unnamed maker"}
          </p>
          <p className="truncate text-sm text-govuk-text-muted">
            {email ?? "No login email"}
          </p>
        </div>
      </div>
      <ul className="mt-3 divide-y divide-black/8 dark:divide-white/10">
        <StatusPill label="Slack" active={Boolean(slackId)} />
        <StatusPill label="Hackatime" active={hackatimeLinked} />
      </ul>
    </>
  );
}
