import { createMcpHandler } from "@modelcontextprotocol/server";
import { authenticateMcpRequest } from "@/lib/mcp/auth";
import { buildMcpServer } from "@/lib/mcp/server";
import {
  createRateLimitResponse,
  rateLimitIdentifier,
  RATE_LIMITS,
} from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ error: "Use POST for MCP requests." }), {
    status: 405,
    headers: { Allow: "POST", "Content-Type": "application/json" },
  });
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticateMcpRequest(request);
  if (auth instanceof Response) return auth;

  const limit = await rateLimitIdentifier(
    `token:${auth.actor.tokenId}`,
    RATE_LIMITS.mcp,
  );
  if (!limit.allowed) {
    return createRateLimitResponse(
      limit,
      "MCP rate limit exceeded. Try again shortly.",
    );
  }

  const handler = createMcpHandler(() => buildMcpServer(auth.actor));
  return handler.fetch(request);
}

export function GET(): Response {
  return methodNotAllowed();
}

export function DELETE(): Response {
  return methodNotAllowed();
}
