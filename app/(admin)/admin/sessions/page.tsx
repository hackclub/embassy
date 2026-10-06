import { requireSuperadminPage } from "@/lib/guards";
import { redis } from "@/lib/redis";
import { isAllowedOperator } from "./revokeSessionsAction";
import RevokeSessionsPanel from "./RevokeSessionsPanel";

export const dynamic = "force-dynamic";

const EPOCH_KEY = "auth:epoch";

export default async function AdminSessionsPage() {
  const user = await requireSuperadminPage();
  const allowed = isAllowedOperator(user.email);

  const raw = allowed ? await redis.get(EPOCH_KEY) : null;
  const parsed = Number(raw);
  const epoch = Number.isFinite(parsed) ? parsed : 0;
  const ttl = allowed ? await redis.ttl(EPOCH_KEY) : -2;

  return (
    <RevokeSessionsPanel
      allowed={allowed}
      operatorEmail={user.email ?? null}
      currentEpoch={epoch}
      currentEpochAt={epoch ? new Date(epoch * 1000).toISOString() : null}
      epochTtlSeconds={ttl}
    />
  );
}