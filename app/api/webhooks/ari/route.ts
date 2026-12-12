import { isAriEnabled } from "@/lib/ari-client";
import { createLogger } from "@/lib/logger";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { createReviewWebhookHandler } from "@/lib/review-webhook/handler";

export const dynamic = "force-dynamic";

// drain only: ships already in ari keep reporting here; ships in thesis are ignored
export const POST = createReviewWebhookHandler({
  source: {
    platform: "ari",
    actor: "ari",
    label: "Ari",
    log: createLogger({ component: "ari-webhook" }),
  },
  secret: () =>
    isAriEnabled() ? (process.env.ARI_WEBHOOK_SECRET ?? null) : null,
  rateLimitConfig: RATE_LIMITS.ariWebhook,
});
