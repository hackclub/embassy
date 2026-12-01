import { protectedResourceMetadata } from "@/lib/mcp/oauth/config";
import { oauthCorsJson, oauthOptions } from "@/lib/mcp/oauth/http";

export const runtime = "nodejs";

export function GET(): Response {
  return oauthCorsJson(protectedResourceMetadata(), 200, {
    "Cache-Control": "public, max-age=300",
  });
}

export function OPTIONS(): Response {
  return oauthOptions();
}
