export function submissionsOpen(): boolean {
  return (process.env.FEATURE_SUBMISSIONS ?? "false").trim().toLowerCase() === "true";
}

export const SUBMISSIONS_CLOSED_MESSAGE =
  "Submissions aren't open yet. Hang tight. You'll get a message when they are.";