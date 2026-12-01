import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerUserReadTools } from "./users";
import type { McpActor } from "../shared";

type FindArgs = {
  where: { OR?: Record<string, unknown>[] };
  select: { displayName?: boolean };
};

let findArgs: FindArgs | null = null;

const storedUser = {
  id: "user-1",
  slackId: "U123",
  displayName: "Preferred Name",
  email: "maker@test.is",
  role: "PARTICIPANT",
  creditsBalance: 0,
  createdAt: new Date(0),
  hackatimeLinkedAt: null,
};

function selectedUser(select: { displayName?: boolean }) {
  const { displayName, ...rest } = storedUser;
  return select.displayName ? { ...rest, displayName } : rest;
}

mock.module("../../../lib/prisma", () => ({
  prisma: {
    user: {
      findMany: async (args: FindArgs) => {
        findArgs = args;
        return [selectedUser(args.select)];
      },
      count: async () => 1,
      findUnique: async (args: FindArgs) => selectedUser(args.select),
    },
  },
}));
mock.module("../../../lib/slack-avatar", () => ({
  fetchSlackDisplayName: async () => "slackhandle",
}));

type ToolHandler = (args: Record<string, unknown>) => Promise<unknown>;

function toolsFor(role: "ADMIN" | "SUPERADMIN"): Map<string, ToolHandler> {
  const handlers = new Map<string, ToolHandler>();
  const server = {
    registerTool(name: string, _definition: unknown, handler: ToolHandler) {
      handlers.set(name, handler);
    },
  } as unknown as McpServer;
  const actor: McpActor = {
    userId: "admin-1",
    role,
    scopes: ["admin:read"],
    tokenId: "token-1",
    tokenName: "test",
    expiresAt: null,
  };
  registerUserReadTools(server, actor);
  return handlers;
}

function textOf(result: unknown): string {
  return (result as { content: { text: string }[] }).content[0]!.text;
}

describe("MCP user read tools name gating", () => {
  beforeEach(() => {
    findArgs = null;
  });

  test("an admin gets the Slack name and cannot search by preferred name", async () => {
    const tools = toolsFor("ADMIN");
    const listed = textOf(await tools.get("list_users")!({ query: "pref", limit: 20, offset: 0 }));
    expect(findArgs!.select.displayName).toBe(false);
    expect(JSON.stringify(findArgs!.where)).not.toContain("displayName");
    expect(listed).toContain('"displayName":"slackhandle"');
    expect(listed).not.toContain("Preferred Name");

    const fetched = textOf(await tools.get("get_user")!({ id: "user-1" }));
    expect(fetched).toContain('"displayName":"slackhandle"');
    expect(fetched).not.toContain("Preferred Name");
  });

  test("a superadmin gets and searches the preferred name", async () => {
    const tools = toolsFor("SUPERADMIN");
    const listed = textOf(await tools.get("list_users")!({ query: "pref", limit: 20, offset: 0 }));
    expect(findArgs!.select.displayName).toBe(true);
    expect(JSON.stringify(findArgs!.where)).toContain("displayName");
    expect(listed).toContain('"displayName":"Preferred Name"');
  });
});
