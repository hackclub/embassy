export const HACKCLUB_PROVIDER_ID = "hackclub";
export const POPUP_CLOSE_PATH = "/auth/popup-close";

export function signInPageUrl(callbackUrl: string): string {
  return `/api/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`;
}

export function popupCloseUrl(finalDestination: string): string {
  return `${POPUP_CLOSE_PATH}?next=${encodeURIComponent(finalDestination)}`;
}
