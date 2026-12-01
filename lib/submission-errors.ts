export const HACKATIME_MISSING_CODE = "hackatime-missing" as const;
export const HACKATIME_ARCHIVED_CODE = "hackatime-archived" as const;
export const HACKATIME_EXPIRED_CODE = "hackatime-expired" as const;
export const HACKATIME_UNAVAILABLE_CODE = "hackatime-unavailable" as const;

export type SubmissionErrorCode =
  | typeof HACKATIME_MISSING_CODE
  | typeof HACKATIME_ARCHIVED_CODE
  | typeof HACKATIME_EXPIRED_CODE
  | typeof HACKATIME_UNAVAILABLE_CODE;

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
