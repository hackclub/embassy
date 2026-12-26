import type { JournalActionResult } from "@/app/actions/journal";

async function isSignedOut(): Promise<boolean> {
  try {
    const response = await fetch("/api/auth/session", { cache: "no-store" });
    const session = await response.json();
    return !session?.user;
  } catch {
    return false;
  }
}

export async function runJournalAction(
  action: () => Promise<JournalActionResult>,
  messages: { failed: string; signedOut: string },
): Promise<JournalActionResult> {
  try {
    // an expired session is redirected before the action runs, so there may be no result
    const result = await action();
    if (result) return result;
  } catch {}
  return {
    error: (await isSignedOut()) ? messages.signedOut : messages.failed,
  };
}
