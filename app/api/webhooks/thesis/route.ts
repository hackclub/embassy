import { createLogger } from "@/lib/logger";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { createReviewWebhookHandler } from "@/lib/review-webhook/handler";
import { isThesisEnabled } from "@/lib/thesis";

export const dynamic = "force-dynamic";

export const POST = createReviewWebhookHandler({
  source: {
    platform: "thesis",
    actor: "thesis",
    label: "Thesis",
    log: createLogger({ component: "thesis-webhook" }),
  },
  secret: () =>
    isThesisEnabled() ? (process.env.THESIS_WEBHOOK_SECRET ?? null) : null,
  rateLimitConfig: RATE_LIMITS.thesisWebhook,
});
