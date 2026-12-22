import { unstable_isUnrecognizedActionError as isUnrecognizedActionError } from "next/navigation";

export const outdatedPageMessage = "Embassy was just updated. Refresh the page and try again.";

// a tab opened before a deploy can call an action the new build no longer has
export function isOutdatedPage(error: unknown): boolean {
  return isUnrecognizedActionError(error);
}

export function actionErrorMessage(error: unknown): string {
  return isOutdatedPage(error) ? outdatedPageMessage : "Something went wrong. Try again.";
}
