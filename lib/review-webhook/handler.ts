import { Ari } from "@hackclub/ari";
import { readBodyWithLimit, BodyTooLargeError } from "@/lib/http";
import {
  rateLimit,
  createRateLimitResponse,
  type RateLimitConfig,
} from "@/lib/rate-limit";
import { deliverReviewEvent } from "./deliver";
import type { ReviewSource } from "./shared";

const maxWebhookBytes = 256 * 1024;

export function createReviewWebhookHandler(options: {
  source: ReviewSource;
  secret: () => string | null;
  rateLimitConfig: RateLimitConfig;
}) {
  const { source } = options;
  const { log, label } = source;
  return async (request: Request): Promise<Response> => {
    const secret = options.secret();
    if (!secret)
      return new Response(`${label} webhooks are not configured.`, {
        status: 503,
      });

    const limit = await rateLimit(request, options.rateLimitConfig);
    if (!limit.allowed) return createRateLimitResponse(limit);

    let raw: Uint8Array;
    try {
      raw = await readBodyWithLimit(request, maxWebhookBytes);
    } catch (e) {
      if (e instanceof BodyTooLargeError) {
        log.error(
          { err: e.message },
          `a ${label} delivery exceeded the read limit; answering 503 so it is retried instead of failed for good`,
        );
        return new Response("Payload too large", { status: 503 });
      }
      throw e;
    }

    const bounded = new Request(request, { body: raw as unknown as BodyInit });
    let reachedHandler = false;
    const response = await Ari.webhooks.createHandler({
      secret,
      async on_event(event, context) {
        reachedHandler = true;
        return deliverReviewEvent(event, context.delivery_id, source);
      },
    })(bounded);

    if (!reachedHandler && response.status === 400) {
      log.warn(
        {
          hasSignature: request.headers.has("x-ari-signature"),
          hasTimestamp: request.headers.has("x-ari-timestamp"),
          hasDeliveryId: request.headers.has("x-ari-delivery-id"),
        },
        `rejected a ${label} webhook that failed verification`,
      );
    }
    return response;
  };
}
