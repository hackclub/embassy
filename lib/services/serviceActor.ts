export type ServiceActorType = "ADMIN" | "API";

export interface ServiceActor {
  userId: string | null;
  auditActor: string;
  actorType: ServiceActorType;
  auditExtra?: Record<string, unknown>;
}

export function adminServiceActor(userId: string): ServiceActor {
  return { userId, auditActor: userId, actorType: "ADMIN" };
}

export function withAuditExtra<Value extends Record<string, unknown>>(
  actor: ServiceActor,
  value: Value,
): Value & Record<string, unknown> {
  return { ...value, ...actor.auditExtra };
}
