export const HACKATIME_MISSING_CODE = "hackatime-missing" as const;

export type SubmissionErrorCode = typeof HACKATIME_MISSING_CODE;

export function missingHackatimeError(missing: string[]): {
  error: string;
  code: SubmissionErrorCode;
} {
  return {
    error: `${missing.join(", ")} isn't on your Hackatime account. Edit the project and pick the exact Hackatime name from the list, then submit again.`,
    code: HACKATIME_MISSING_CODE,
  };
}
