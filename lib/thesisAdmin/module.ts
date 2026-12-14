import type { MinRole } from "./authorize";
import type { AdminClaims, AdminResult, HttpMethod } from "./types";
import type { AdminAuditEntry, ResolvedActor } from "./actor";
import type { FieldShape } from "./validation";

export interface AdminContext<
  Query extends object = object,
  Body extends object = object,
> {
  claims: AdminClaims;
  params: Record<string, string>;
  query: Query;
  body: Body;
  actor: () => Promise<ResolvedActor>;
  audit: (entry: AdminAuditEntry) => Promise<void>;
  assertNotSelf: (targetUserId: string, message: string) => Promise<void>;
}

export interface AdminRoute {
  method: HttpMethod;
  pattern: string;
  action: string;
  minRole: MinRole;
  systemOk: boolean;
  mutatesMoney: boolean;
  query: FieldShape<object>;
  body: FieldShape<object> | null;
  handler: (context: AdminContext) => Promise<AdminResult>;
}

export interface RouteInput<Query extends object, Body extends object> {
  method: HttpMethod;
  pattern: string;
  action: string;
  minRole?: "admin" | "superadmin";
  systemOk?: boolean;
  mutatesMoney?: boolean;
  query?: FieldShape<Query>;
  body?: FieldShape<Body>;
  handler: (context: AdminContext<Query, Body>) => Promise<AdminResult>;
}

export function defineRoute<
  Query extends object = object,
  Body extends object = object,
>(input: RouteInput<Query, Body>): AdminRoute {
  return {
    method: input.method,
    pattern: input.pattern,
    action: input.action,
    minRole: input.minRole ?? "admin",
    systemOk: input.systemOk ?? true,
    mutatesMoney: input.mutatesMoney ?? false,
    query: (input.query ?? {}) as FieldShape<object>,
    body: (input.body ?? null) as FieldShape<object> | null,
    handler: input.handler as AdminRoute["handler"],
  };
}

export interface AdminModule {
  key: string;
  actions: readonly string[];
  superadminActions?: readonly string[];
  statuses?: readonly string[];
  queues?: readonly string[];
  enabled?: () => boolean;
  routes: readonly AdminRoute[];
}

export function defineModule(module: AdminModule): AdminModule {
  return module;
}
