const noticeCopy: Record<string, string> = {
  linked:
    "Lapse is connected. You can attach your timelapses to a journal entry now.",
  denied:
    "Lapse was not connected because you said no. You can try again any time.",
  state_mismatch:
    "That Lapse connection expired or was not started here. Please try again.",
  token_error:
    "Lapse did not accept the connection. Please try again in a moment.",
  already_linked:
    "That Lapse account is already connected to another Embassy account.",
  unconfigured: "Lapse login is not set up.",
  unlinked: "Lapse is disconnected.",
};

export function lapseNoticeFor(status: string | undefined): string | null {
  if (!status || !Object.hasOwn(noticeCopy, status)) return null;
  return noticeCopy[status] ?? null;
}

export default function LapseStatusNotice({
  status,
  linked,
  returnTo,
}: {
  status: string | undefined;
  linked: boolean;
  returnTo: string;
}) {
  const notice = lapseNoticeFor(status);
  if (!notice && !linked) return null;
  return (
    <div className="mt-3 space-y-2">
      {notice && (
        <p
          role="status"
          className="rounded-xl bg-black/[0.04] px-4 py-3 text-sm dark:bg-white/[0.05]"
        >
          {notice}
        </p>
      )}
      {linked && (
        <form method="post" action="/api/lapse/disconnect">
          <input type="hidden" name="returnTo" value={returnTo} />
          <button
            type="submit"
            className="text-sm underline underline-offset-4 hover:opacity-80 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue"
          >
            Disconnect Lapse
          </button>
        </form>
      )}
    </div>
  );
}
