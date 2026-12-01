import { mock } from "bun:test";
import { describe, expect, test } from "bun:test";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerPassportReadTools } from "./passport";
import type { McpActor } from "../shared";

const ORG_A = "org-alpha";
const ORG_B = "org-beta";

type OrderRow = {
  id: string;
  orgId: string;
  currentState: string;
  status: string;
  recipientEmail: string;
};

const ORDERS: OrderRow[] = [
  { id: "o1", orgId: ORG_A, currentState: "DELIVERED", status: "PENDING", recipientEmail: "a@test.is" },
  { id: "o2", orgId: ORG_B, currentState: "SHIPPING", status: "PENDING", recipientEmail: "b@test.is" },
];

let createdWhere: Record<string, unknown> = {};
let membershipOrgIds: string[] = [];

const prismaMock = {
  orgMember: {
    findMany: async ({ select }: { select: { orgId: true } }) =>
      membershipOrgIds.map((orgId) => ({ orgId })),
  },
  passportOrder: {
    findMany: async ({ where }: { where: Record<string, unknown> }) => {
      createdWhere = where;
      const list = selectedOrders(where);
      return list.map((o) => ({
        id: o.id,
        org: { name: "org" },
        ysws: { name: "ysws" },
        currentState: o.currentState,
        status: o.status,
        totalQuantity: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        archivedAt: null,
        createdByUserId: null,
        user: { displayName: null },
        recipientUserId: null,
        shopOrderId: null,
      }));
    },
    count: async ({ where }: { where: Record<string, unknown> }) =>
      selectedOrders(where).length,
    findFirst: async (args: { where: Record<string, unknown> }) => {
      createdWhere = args.where;
      const found = selectedOrders(args.where)[0];
      if (!found) return null;
      return {
        id: found.id,
        org: { name: "org" },
        ysws: { name: "ysws" },
        currentState: found.currentState,
        status: found.status,
        totalQuantity: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        archivedAt: null,
        createdByUserId: null,
        user: { displayName: null },
        recipientUserId: null,
        shopOrderId: null,
        _count: { recipients: 0 },
        events: [],
        shipments: [
          {
            trackingNumber: "TN123",
            carrier: "UPS",
            status: "in_transit",
            shippedAt: new Date(),
            deliveredAt: null,
            createdAt: new Date(),
          },
        ],
      };
    },
  },
};

function selectedOrders(where: Record<string, unknown>): OrderRow[] {
  const orgFilter = where.orgId as { in?: string[] } | string | undefined;
  const idFilter = where.id as string | undefined;
  const allowedOrgIds =
    typeof orgFilter === "string"
      ? [orgFilter]
      : orgFilter?.in && (orgFilter.in as string[]).length > 0
        ? (orgFilter.in as string[])
        : ORDERS.map((o) => o.orgId);
  if (idFilter) {
    return ORDERS.filter((o) => o.id === idFilter && allowedOrgIds.includes(o.orgId));
  }
  return ORDERS.filter((o) => allowedOrgIds.includes(o.orgId));
}

mock.module("../../../lib/prisma", () => ({ prisma: prismaMock }));
mock.module("../../../lib/org", () => ({
  orgScopeForActor: async () =>
    membershipOrgIds.length > 0 ? [...membershipOrgIds] : null,
  orgScopeWhere: (
    scope: string[] | null,
    column = "orgId",
  ): Record<string, unknown> => {
    if (scope === null) return {};
    return { [column]: { in: scope } };
  },
}));

type ToolHandler = (args: Record<string, unknown>) => Promise<unknown>;

const handlers = new Map<string, ToolHandler>();

const server = {
  registerTool(name: string, _def: unknown, handler: ToolHandler) {
    handlers.set(name, handler);
  },
} as unknown as McpServer;

function actor(role: "ADMIN" | "SUPERADMIN"): McpActor {
  return {
    userId: "admin-1",
    role,
    scopes: ["admin:read"],
    tokenId: "token-1",
    tokenName: "test",
    expiresAt: null,
  };
}

describe("MCP passport read tools org scoping", () => {
  test("a superadmin sees every org", async () => {
    registerPassportReadTools(server, actor("SUPERADMIN"));
    const result = await handlers.get("list_passport_orders")!({});
    createdWhere = {};
    const mined = (result as { content: { text: string }[] }).content[0]!.text;
    expect(mined).toContain('"id":"o1"');
    expect(mined).toContain('"id":"o2"');
  });

  test("an admin scoped to one org only sees that org's orders", async () => {
    membershipOrgIds = [ORG_A];
    const result = await handlers.get("list_passport_orders")!({});
    const mined = (result as { content: { text: string }[] }).content[0]!.text;
    expect(mined).toContain('"id":"o1"');
    expect(mined).not.toContain('"id":"o2"');
    expect(createdWhere).toEqual({ orgId: { in: [ORG_A] } });
  });

  test("an admin cannot fetch an order from an org outside their scope", async () => {
    membershipOrgIds = [ORG_A];
    await expect(handlers.get("get_passport_order")!({ id: "o2" })).rejects.toThrow(
      "Passport order not found.",
    );
    expect(createdWhere).toEqual({ id: "o2", orgId: { in: [ORG_A] } });
  });

  test("an admin can fetch an order inside their scope", async () => {
    membershipOrgIds = [ORG_A];
    const result = await handlers.get("get_passport_order")!({ id: "o1" });
    const mined = (result as { content: { text: string }[] }).content[0]!.text;
    expect(mined).toContain('"id":"o1"');
    expect(mined).toContain("TN123");
  });
});