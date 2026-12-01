import { NextResponse } from "next/server";
import logger from "@/lib/logger";
import { authenticateMcpRequest } from "@/lib/mcp/auth";
import { hasMcpScope, isSuperadminActor } from "@/lib/mcp/shared";
import { loadBudgetFeed } from "@/lib/services/budgetFeed.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

// money totals are superadmin-only on the dashboard too, so the token must belong to one
export async function GET(request: Request): Promise<Response> {
  const auth = await authenticateMcpRequest(request);
  if (auth instanceof Response) return auth;

  if (!isSuperadminActor(auth.actor)) {
    return NextResponse.json({ error: "The budget needs a superadmin's token." }, { status: 403, headers });
  }
  if (!hasMcpScope(auth.actor, "admin:read")) {
    return NextResponse.json({ error: "This token is missing the admin:read scope." }, { status: 403, headers });
  }

  try {
    return NextResponse.json(await loadBudgetFeed(), { status: 200, headers });
  } catch (error) {
    logger.error({ err: error instanceof Error ? error.message : String(error) }, "budget_feed_failed");
    return NextResponse.json({ error: "Could not read the budget." }, { status: 503, headers });
  }
}
