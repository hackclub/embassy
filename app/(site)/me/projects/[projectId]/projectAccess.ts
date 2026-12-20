import type { Role } from "@/lib/org";

export type ProjectAccess = "maker" | "readOnly" | null;

export function decideProjectAccess({
  viewerId,
  viewerRole,
  ownerId,
  memberIds,
}: {
  viewerId: string;
  viewerRole: Role;
  ownerId: string;
  memberIds: string[];
}): ProjectAccess {
  if (viewerId === ownerId || memberIds.includes(viewerId)) return "maker";
  if (viewerRole === "SUPERADMIN") return "readOnly";
  return null;
}
