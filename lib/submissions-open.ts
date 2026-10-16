/**
 * Submissions are held shut until the programme opens. Off by default, so an
 * env that was never set cannot ship projects to review by accident.
 */
export function submissionsOpen(): boolean {
  return (process.env.FEATURE_SUBMISSIONS ?? "false").trim().toLowerCase() === "true";
}

export const SUBMISSIONS_CLOSED_MESSAGE =
  "Submissions aren't open yet. Hang tight — you'll get a message when they are.";