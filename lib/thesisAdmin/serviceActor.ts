import { emailHash } from "@/lib/audit";
import type { ServiceActor } from "@/lib/services/serviceActor";
import type { AdminContext } from "./module";

export async function apiServiceActor(
  context: AdminContext,
): Promise<ServiceActor> {
  const { claims } = context;
  const resolved = await context.actor();
  const fallbackActor =
    claims.actor === "system" ? "system" : emailHash(claims.actor);
  return {
    userId: resolved.userId,
    auditActor: resolved.userId ?? fallbackActor,
    actorType: "API",
    auditExtra: {
      via: "thesis",
      thesisKeyId: claims.keyId,
      thesisActorSlackId: claims.actorSlackId || null,
      thesisRole: claims.role,
    },
  };
}
