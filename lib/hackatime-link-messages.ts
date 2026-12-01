
export type HackatimeBannerVariant = "success" | "warning" | "error";

export type HackatimeBanner = {
  title: string;
  text: string;
  variant: HackatimeBannerVariant;
};

export const HACKATIME_LINK_BANNERS: Record<string, HackatimeBanner> = {
  linked: {
    title: "Hackatime linked",
    text: "Your Hackatime account is connected. Link it to a project so the time you work on it counts.",
    variant: "success",
  },
  denied: {
    title: "Hackatime not linked",
    text: "You declined the Hackatime connection request. You can try again at any time.",
    variant: "warning",
  },
  unconfigured: {
    title: "Hackatime not linked",
    text: "Hackatime linking is not available right now. Try again later.",
    variant: "warning",
  },
  token_error: {
    title: "Hackatime link failed",
    text: "There was a problem getting an access token from Hackatime. Please try again.",
    variant: "error",
  },
  state_mismatch: {
    title: "Hackatime link failed",
    text: "The connection could not be verified. Please start again.",
    variant: "error",
  },
  email_mismatch: {
    title: "Hackatime account doesn't match",
    text: "Your Hackatime account needs the same email or the same Hack Club Slack account as your account here. Sign in to Hackatime with Slack or update its email, then link again.",
    variant: "error",
  },
  already_linked: {
    title: "Hackatime already linked",
    text: "That Hackatime account is already linked to another account here. If that's you, unlink the old account first.",
    variant: "error",
  },
};

export function hackatimeLinkBanner(status: string | undefined): HackatimeBanner | undefined {
  return status ? HACKATIME_LINK_BANNERS[status] : undefined;
}
