export type AdminRole = "superadmin" | "admin" | "reviewer" | "system";

export const adminRoles: readonly AdminRole[] = [
  "superadmin",
  "admin",
  "reviewer",
  "system",
];

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface AdminClaims {
  keyId: string;
  actor: string;
  actorSlackId: string;
  role: AdminRole;
  pii: boolean;
}

export interface AdminResult {
  status: number;
  body: unknown;
}

export const ok = (body: unknown): AdminResult => ({ status: 200, body });
export const created = (body: unknown): AdminResult => ({ status: 201, body });
