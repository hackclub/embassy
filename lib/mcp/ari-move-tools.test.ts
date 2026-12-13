import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import type { McpActor } from "./shared";

const auditLog = mock<(params: unknown) => Promise<undefined>>(
  async () => undefined,
);
const move = mock<(options: { apply?: boolean }) => Promise<unknown>>(
  async (options) => ({
    ok: true,
    apply: options.apply === true,
    rows: [{ id: "sub-1", action: options.apply ? "moved" : "move" }],
    counts: { [options.apply ? "moved" : "move"]: 1 },
  }),
);

mock.module("@/lib/audit", () => ({ auditLog }));
mock.module("@/lib/review-move", () => ({ moveAriPendingToThesis: move }));
const realRateLimit = await import("@/lib/rate-limit");
mock.module("@/lib/rate-limit", () => ({
  ...realRateLimit,
  rateLimitIdentifier: async () => ({
    allowed: true,
    remaining: 1,
    resetTime: Date.now() + 60_000,
    totalRequests: 1,
  }),
}));

const { registerAriMoveTools } = await import("./ari-move-tools");

type Handler = (args: Record<string, unknown>) => Promise<{
  structuredContent: Record<string, unknown>;
}>;

function tool(role: McpActor["role"] = "SUPERADMIN"): Handler {
  let handler: Handler | undefined;
  const server = {
    registerTool(name: string, _definition: unknown, callback: Handler) {
      if (name === "move_ari_pending_to_thesis") handler = callback;
    },
  } as unknown as McpServer;
  registerAriMoveTools(server, {
    userId: "admin-1",
    role,
    scopes: ["admin:read", "admin:write"],
    tokenId: "token-1",
    tokenName: "test",
    expiresAt: null,
  });
  if (!handler) throw new Error("tool was not registered");
  return handler;
}

beforeEach(() => {
  auditLog.mockClear();
  move.mockClear();
});

describe("move_ari_pending_to_thesis", () => {
  test("refuses anyone below superadmin", async () => {
    await expect(tool("ADMIN")({})).rejects.toThrow("Only superadmins");
    expect(move).not.toHaveBeenCalled();
  });

  test("is a dry run unless apply is true, and a dry run writes no audit", async () => {
    const result = await tool()({});
    expect(move.mock.calls[0]?.[0]).toMatchObject({ apply: false });
    expect(result.structuredContent.apply).toBe(false);
    expect(auditLog).not.toHaveBeenCalled();
  });

  test("an applied move is audited with its counts", async () => {
    const result = await tool()({ apply: true, limit: 1 });
    expect(move.mock.calls[0]?.[0]).toMatchObject({ apply: true, limit: 1 });
    expect(result.structuredContent.counts).toEqual({ moved: 1 });
    expect(auditLog).toHaveBeenCalledTimes(1);
  });
});
