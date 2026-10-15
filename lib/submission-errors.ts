export const HACKATIME_MISSING_CODE = "hackatime-missing" as const;
export const HACKATIME_ARCHIVED_CODE = "hackatime-archived" as const;
export const HACKATIME_EXPIRED_CODE = "hackatime-expired" as const;
export const HACKATIME_UNAVAILABLE_CODE = "hackatime-unavailable" as const;
export const UNJOURNALED_TIME_CODE = "unjournaled-time" as const;

export type SubmissionErrorCode =
  | typeof HACKATIME_MISSING_CODE
  | typeof HACKATIME_ARCHIVED_CODE
  | typeof HACKATIME_EXPIRED_CODE
  | typeof HACKATIME_UNAVAILABLE_CODE
  | typeof UNJOURNALED_TIME_CODE;

export function missingHackatimeError(missing: string[]): {
  error: string;
  code: SubmissionErrorCode;
} {
  return {
    error: `${missing.join(", ")} isn't on your Hackatime account. Edit the project and pick the exact Hackatime name from the list, then submit again. If you renamed it in Hackatime just now, wait a minute for the list to refresh and try again.`,
    code: HACKATIME_MISSING_CODE,
  };
}

export function archivedHackatimeError(archived: string[]): {
  error: string;
  code: SubmissionErrorCode;
} {
  return {
    error: `${archived.join(", ")} is archived on your Hackatime account, so it can't back a submission. Unarchive it in Hackatime, or edit the project and pick the active name.`,
    code: HACKATIME_ARCHIVED_CODE,
  };
}

export function formatShortHours(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0h";
  if (seconds < 60) return "under a minute";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const whole = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${whole}h` : `${whole}h ${rest}m`;
}

export function unjournaledTimeError(
  journaledSeconds: number,
  unjournaledSeconds: number,
): {
  error: string;
  code: SubmissionErrorCode;
  journaledSeconds: number;
  unjournaledSeconds: number;
} {
  const kept = formatShortHours(journaledSeconds);
  const leftOut = formatShortHours(unjournaledSeconds);
  return {
    error: `Only journaled time counts toward review. You have ${leftOut} of tracked time with no journal entry, so it stays out of this submission. Write an entry to keep it, or submit again to ship with ${kept} only.`,
    code: UNJOURNALED_TIME_CODE,
    journaledSeconds,
    unjournaledSeconds,
  };
}
