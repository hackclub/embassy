import { redirect } from "next/navigation";
import { hcaExtendedScopes, signIn } from "@/auth";
import { getActiveUser } from "@/lib/active-user";
import { refreshHcaAddress } from "@/lib/hcaAddressRefresh";
import { markHcaFetched } from "@/lib/hca-scopes";
import { rateLimitIdentifier, RATE_LIMITS } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const refreshPath = "/me/address/refresh";
const shopPath = "/me/shop";

export async function GET() {
  const user = await getActiveUser();
  if (!user) {
    redirect(`/auth/signin?callbackUrl=${encodeURIComponent(refreshPath)}`);
  }
  const limit = await rateLimitIdentifier(user.id, RATE_LIMITS.addressRefresh);
  if (limit.allowed) {
    const result = await refreshHcaAddress(user.id).catch(() => null);
    if (result?.status === "ok" || result?.status === "held") redirect(markHcaFetched(shopPath));
  }
  await signIn(
    "hackclub",
    { redirectTo: markHcaFetched(shopPath) },
    { scope: hcaExtendedScopes() },
  );
}
