import { emailHash } from "@/lib/audit";
import type { Role } from "@/generated/prisma/client";
import type { AdminContext } from "./module";

export interface StaffActor {
  userId: string | null;
  auditActor: string;
  role: Role;
}

// the shop, order and budget services were written for a signed-in admin; this is the same shape built from signed claims
export async function staffActor(context: AdminContext): Promise<StaffActor> {
  const resolved = await context.actor();
  const { claims } = context;
  return {
    userId: resolved.userId,
    auditActor:
      resolved.userId ??
      (claims.actor === "system" ? "system" : emailHash(claims.actor)),
    role: claims.role === "superadmin" ? "SUPERADMIN" : "ADMIN",
  };
}

export function serviceActor(actor: StaffActor) {
  return { id: actor.auditActor, role: actor.role };
}
