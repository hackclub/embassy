import { RATE_LIMITS, rateLimitIdentifier } from "@/lib/rate-limit";
import { ShopAdminError } from "@/lib/services/shop-admin.service";
import type { ShopAdminActor } from "@/lib/services/shop-admin.service";
import { BudgetAdminError } from "@/lib/services/budget-admin.service";
import type { BudgetActor } from "@/lib/services/budget-admin.service";
import type { McpActor } from "./shared";

export function toShopActor(actor: McpActor): ShopAdminActor {
  return { id: actor.userId, role: actor.role };
}

export function toBudgetActor(actor: McpActor): BudgetActor {
  return { id: actor.userId, role: actor.role };
}

export async function assertWriteAllowed(tokenId: string): Promise<void> {
  const result = await rateLimitIdentifier(tokenId, RATE_LIMITS.mcpWrite);
  if (!result.allowed) throw new Error("Write rate limit exceeded. Try again shortly.");
}

export function rethrowExpected(err: unknown): never {
  if (err instanceof ShopAdminError || err instanceof BudgetAdminError) {
    throw new Error(err.message);
  }
  throw err;
}
