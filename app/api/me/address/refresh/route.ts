import { NextResponse } from "next/server";
import { getActiveUser } from "@/lib/active-user";
import { getBaseUrl } from "@/lib/base-url";
import { refreshHcaAddress } from "@/lib/hcaAddressRefresh";
import { createLogger } from "@/lib/logger";
import {
  createRateLimitResponse,
  rateLimitIdentifier,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { isSameOrigin } from "@/lib/same-origin";

export const dynamic = "force-dynamic";

const routeLogger = createLogger({ component: "address-refresh" });
const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  if (!isSameOrigin(request, getBaseUrl())) {
    return NextResponse.json(
      { error: "Forbidden" },
      { status: 403, headers: noStore },
    );
  }

  const user = await getActiveUser();
  if (!user) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: noStore },
    );
  }

  const limit = await rateLimitIdentifier(user.id, RATE_LIMITS.addressRefresh);
  if (!limit.allowed) {
    return createRateLimitResponse(
      limit,
      "Too many address checks. Try again in a minute.",
    );
  }

  try {
    const result = await refreshHcaAddress(user.id);
    if (result.status === "upstream_error") {
      return NextResponse.json(
        { error: "Hack Club Auth is not answering right now." },
        { status: 502, headers: noStore },
      );
    }
    return NextResponse.json(result, { headers: noStore });
  } catch (error) {
    routeLogger.error(
      {
        userId: user.id,
        err: error instanceof Error ? error.message : String(error),
      },
      "address_refresh_failed",
    );
    return NextResponse.json(
      { error: "Could not refresh" },
      { status: 502, headers: noStore },
    );
  }
}
