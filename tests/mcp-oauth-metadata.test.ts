import { describe, expect, test } from "bun:test";
import * as protectedResource from "@/app/.well-known/oauth-protected-resource/route";
import * as protectedResourcePath from "@/app/.well-known/oauth-protected-resource/[...path]/route";
import * as authorizationServer from "@/app/.well-known/oauth-authorization-server/route";
import * as openid from "@/app/.well-known/openid-configuration/route";
import {
  authorizationServerMetadata,
  protectedResourceMetadata,
} from "@/lib/mcp/oauth/config";

const discoveryRoutes = [
  ["protected resource", protectedResource, protectedResourceMetadata],
  ["protected resource path", protectedResourcePath, protectedResourceMetadata],
  ["authorization server", authorizationServer, authorizationServerMetadata],
  ["openid configuration", openid, authorizationServerMetadata],
] as const;

describe("MCP OAuth discovery", () => {
  for (const [name, route, metadata] of discoveryRoutes) {
    test(`${name} is public, cacheable, and CORS-readable`, async () => {
      const response = route.GET();
      expect(response.status).toBe(200);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.headers.get("cache-control")).toBe("public, max-age=300");
      expect(await response.json()).toEqual(metadata());
    });

    test(`${name} answers OPTIONS`, () => {
      const response = route.OPTIONS();
      expect(response.status).toBe(204);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
    });
  }
});
