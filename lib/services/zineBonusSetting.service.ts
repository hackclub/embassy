import { auditLog } from "@/lib/audit";
import { getZineBonusEnabled, setZineBonusEnabled } from "@/lib/appSettings";
import { withAuditExtra, type ServiceActor } from "@/lib/services/serviceActor";

export async function changeZineBonusEnabled(input: {
  actor: ServiceActor;
  enabled: boolean;
}): Promise<{ before: boolean; after: boolean }> {
  const before = await getZineBonusEnabled();
  await setZineBonusEnabled(input.enabled);
  await auditLog({
    entityType: "AppSetting",
    entityId: "default",
    action: "ZINE_BONUS_SETTING_CHANGED",
    actor: input.actor.auditActor,
    actorType: input.actor.actorType,
    beforeValue: { zineBonusEnabled: before },
    afterValue: withAuditExtra(input.actor, {
      zineBonusEnabled: input.enabled,
    }),
    description: input.enabled
      ? "Turned zine bonus payouts on"
      : "Turned zine bonus payouts off",
  });
  return { before, after: input.enabled };
}
