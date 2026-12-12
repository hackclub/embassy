import { ApiError, conflict, forbidden, invalid, notFound } from "./errors";
import { BudgetAdminError } from "@/lib/services/budget-admin.service";
import { FulfillmentError } from "@/lib/services/fulfillment.service";
import { ShopAdminError } from "@/lib/services/shop-admin.service";
import { ShopError } from "@/lib/services/shop.service";

const conflictCodes = new Set([
  "conflict",
  "has_orders",
  "not_pending",
  "not_reopenable",
  "over_grant_cap",
  "already_cancelled",
  "not_refundable",
]);

function fromCode(code: string, message: string): ApiError | null {
  if (code === "forbidden") return forbidden(message);
  if (code === "not_found") return notFound(message);
  if (code === "invalid") return invalid(message);
  if (conflictCodes.has(code)) return conflict(message);
  return null;
}

// service errors carry text written for admins, so they are safe to pass on
export function translateServiceError(error: unknown): unknown {
  if (
    error instanceof ShopAdminError ||
    error instanceof FulfillmentError ||
    error instanceof ShopError
  ) {
    return fromCode(error.code, error.message) ?? error;
  }
  if (error instanceof BudgetAdminError) {
    if (/not found/i.test(error.message)) return notFound(error.message);
    if (/only manual/i.test(error.message)) return conflict(error.message);
    return invalid(error.message);
  }
  return error;
}

export async function viaServices<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw translateServiceError(error);
  }
}
