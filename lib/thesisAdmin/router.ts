import { ApiError, notFound, unsupported } from "./errors";
import type { AdminModule, AdminRoute } from "./module";
import { capabilitiesRoute } from "./capabilities";
import type { HttpMethod } from "./types";

export const basePath = "/api/thesis/v1";

export interface ResolvedRoute {
  route: AdminRoute;
  adminModule: AdminModule | null;
  params: Record<string, string>;
}

function matchPattern(
  pattern: string,
  segments: string[],
): Record<string, string> | null {
  const parts = pattern.split("/").filter(Boolean);
  if (parts.length !== segments.length) return null;
  const params: Record<string, string> = {};
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] as string;
    const segment = segments[index] as string;
    if (part.startsWith(":")) params[part.slice(1)] = segment;
    else if (part !== segment) return null;
  }
  return params;
}

export function routeSegments(path: string): string[] | null {
  if (path !== basePath && !path.startsWith(basePath + "/")) return null;
  try {
    return path
      .slice(basePath.length)
      .split("/")
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment));
  } catch {
    return null;
  }
}

// a route whose module is switched off, or whose action the module does not declare, is 422
export function resolveRoute(
  modules: readonly AdminModule[],
  method: HttpMethod,
  path: string,
): ResolvedRoute {
  const segments = routeSegments(path);
  if (!segments) throw notFound();
  const capabilities = capabilitiesRoute(modules);
  const builtin = matchPattern(capabilities.pattern, segments);
  if (builtin && capabilities.method === method) {
    return { route: capabilities, adminModule: null, params: builtin };
  }
  for (const adminModule of modules) {
    for (const route of adminModule.routes) {
      if (route.method !== method) continue;
      const params = matchPattern(route.pattern, segments);
      if (!params) continue;
      if (adminModule.enabled && !adminModule.enabled()) throw unsupported();
      if (!adminModule.actions.includes(route.action)) throw unsupported();
      return { route, adminModule, params };
    }
  }
  throw notFound();
}

export function assertKnownMethod(method: string): HttpMethod {
  if (["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method))
    return method as HttpMethod;
  throw new ApiError("not_found", "Not found.");
}
