export const HACKCLUB_PROVIDER_ID = "hackclub";
export const POPUP_CLOSE_PATH = "/auth/popup-close";

/** Generic sign-in page (full-page GET redirect target for server code). */
export function signInPageUrl(callbackUrl: string): string {
  return `/api/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`;
}

/**
 * Where the OAuth flow should land inside the login popup: the close page
 * posts a message to the opener and closes itself.
 */
export function popupCloseUrl(finalDestination: string): string {
  return `${POPUP_CLOSE_PATH}?next=${encodeURIComponent(finalDestination)}`;
}
