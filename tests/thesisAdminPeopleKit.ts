import { mock } from "bun:test";
import { keyId, secret, signedRequest, store } from "./thesisAdminKit";

export { keyId, secret, signedRequest, store };

type Row = Record<string, unknown>;
type Args = { where?: Row; select?: Row; data?: Row; [key: string]: unknown };

export const world = {
  users: [] as Row[],
  creditTransactions: [] as Row[],
  submissions: [] as Row[],
  auditRows: [] as Row[],
  projects: [] as Row[],
  shopOrders: [] as Row[],
  mcpTokens: [] as Row[],
  appSetting: { zineBonusEnabled: true },
  calls: [] as string[],
  userSelects: [] as unknown[],
  ledgerSummaryDown: false,
};

export function resetWorld(): void {
  world.users = [];
  world.creditTransactions = [];
  world.submissions = [];
  world.auditRows = [];
  world.projects = [];
  world.shopOrders = [];
  world.mcpTokens = [];
  world.appSetting = { zineBonusEnabled: true };
  world.calls = [];
  world.userSelects = [];
  world.ledgerSummaryDown = false;
}

// keeps only the selected scalar columns so a leak shows up in the response
function pick(row: Row, select: Row | undefined): Row {
  if (!select) return { ...row };
  const out: Row = {};
  for (const [key, wanted] of Object.entries(select)) {
    if (wanted && key in row) out[key] = row[key];
  }
  return out;
}

function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, expected]) => {
    if (key === "OR") {
      return (expected as Row[]).some((branch) => matches(row, branch));
    }
    const actual = row[key];
    if (
      expected &&
      typeof expected === "object" &&
      !(expected instanceof Date)
    ) {
      const condition = expected as Row;
      if ("in" in condition)
        return (condition.in as unknown[]).includes(actual);
      if ("not" in condition)
        return condition.not === null
          ? actual != null
          : actual !== condition.not;
      if ("contains" in condition) {
        return String(actual ?? "")
          .toLowerCase()
          .includes(String(condition.contains).toLowerCase());
      }
      if ("gt" in condition) return Number(actual) > Number(condition.gt);
      if ("equals" in condition) return actual === condition.equals;
      return true;
    }
    return actual === expected;
  });
}

const rows =
  (source: () => Row[]) =>
  async (args: Args = {}) => {
    const found = source().filter((row) => matches(row, args.where));
    const skipped = found.slice(Number(args.skip ?? 0));
    const taken =
      args.take === undefined ? skipped : skipped.slice(0, Number(args.take));
    return taken.map((row) => pick(row, args.select));
  };

const unique =
  (source: () => Row[]) =>
  async (args: Args = {}) => {
    const found = source().find((row) => matches(row, args.where));
    return found ? pick(found, args.select) : null;
  };

const { prisma } = await import("@/lib/prisma");
const db = prisma as unknown as Record<string, unknown>;
const kitUser = db.user as Record<string, (args: Args) => Promise<unknown>>;

export const fakes = {
  userUpdate: mock(async (args: Args) => {
    world.calls.push(`user.update:${JSON.stringify(args.data)}`);
    const found = world.users.find((row) => matches(row, args.where));
    if (found) Object.assign(found, resolveIncrements(found, args.data ?? {}));
    return found ?? {};
  }),
  userCount: mock(
    async (args: Args = {}) =>
      world.users.filter((row) => matches(row, args.where)).length,
  ),
};

function resolveIncrements(row: Row, data: Row): Row {
  const out: Row = {};
  for (const [key, value] of Object.entries(data)) {
    const increment = (value as { increment?: number } | null)?.increment;
    out[key] =
      increment === undefined ? value : Number(row[key] ?? 0) + increment;
  }
  return out;
}

const record = (name: string, result: unknown = { count: 0 }) =>
  mock(async (args?: unknown) => {
    world.calls.push(`${name}:${JSON.stringify(args ?? null)}`);
    return result;
  });

const userFindUnique = async (args: Args) => {
  world.userSelects.push(args.select);
  const found = world.users.find((row) => matches(row, args.where));
  if (found) return pick(found, args.select);
  return kitUser.findUnique?.(args) ?? null;
};

Object.assign(db, {
  $transaction: async (work: unknown) =>
    typeof work === "function"
      ? (work as (client: unknown) => unknown)(db)
      : Promise.all(work as Promise<unknown>[]),
  $queryRaw: record("queryRaw", []),
});

db.user = {
  findUnique: userFindUnique,
  findFirst: kitUser.findFirst,
  findMany: async (args: Args = {}) => {
    world.userSelects.push(args.select);
    return rows(() => world.users)(args);
  },
  count: fakes.userCount,
  update: fakes.userUpdate,
};

const audit = db.auditLog as Record<string, unknown>;
audit.findMany = async (args: Args = {}) => rows(() => world.auditRows)(args);
audit.count = async (args: Args = {}) =>
  world.auditRows.filter((row) => matches(row, args.where)).length;

db.creditTransaction = {
  groupBy: async (args: Args) => {
    if (world.ledgerSummaryDown) throw new Error("read timed out");
    const mine = world.creditTransactions.filter((row) =>
      matches(row, args.where),
    );
    const types = [...new Set(mine.map((row) => row.type))];
    return types.map((type) => ({
      type,
      _sum: {
        amount: mine
          .filter((row) => row.type === type)
          .reduce((total, row) => total + Number(row.amount), 0),
      },
    }));
  },
  findMany: rows(() => world.creditTransactions),
  findUnique: unique(() => world.creditTransactions),
  count: async (args: Args = {}) =>
    world.creditTransactions.filter((row) => matches(row, args.where)).length,
  create: mock(async (args: Args) => {
    const row = {
      id: `tx${world.creditTransactions.length + 1}`,
      createdAt: new Date("2026-12-12T18:00:00Z"),
      ...args.data,
    };
    world.creditTransactions.push(row);
    return pick(row, args.select);
  }),
};

db.submission = {
  groupBy: async () => [],
  findFirst: async (args: Args) => {
    const found = world.submissions.find((row) => matches(row, args.where));
    return found ? pick(found, args.select) : null;
  },
  findMany: record("submission.findMany", []),
  count: async () => 0,
  aggregate: async () => ({ _sum: { ariApprovedHours: 0 } }),
};
db.project = {
  findMany: rows(() => world.projects),
  updateMany: record("project.updateMany", { count: 0 }),
};
db.shopOrder = {
  findMany: rows(() => world.shopOrders),
  update: record("shopOrder.update"),
};
db.shopGift = {
  findMany: async () => [],
  updateMany: record("shopGift.updateMany"),
};
db.shopItem = { updateMany: record("shopItem.updateMany") };
db.passportOrder = { updateMany: record("passportOrder.updateMany") };
db.referral = { findUnique: async () => null, count: async () => 0 };
db.mcpOAuthRefreshToken = {
  updateMany: record("mcpOAuthRefreshToken.updateMany"),
};
db.session = { deleteMany: record("session.deleteMany") };
db.organizerYSWSMembership = {
  deleteMany: record("organizerYSWSMembership.deleteMany"),
};
db.appSetting = {
  findUnique: async () => ({ ...world.appSetting }),
  upsert: mock(async (args: Args) => {
    Object.assign(world.appSetting, args.update);
    return world.appSetting;
  }),
};
db.mcpToken = {
  findMany: rows(() => world.mcpTokens),
  count: async (args: Args = {}) =>
    world.mcpTokens.filter((row) => matches(row, args.where)).length,
  findUnique: unique(() => world.mcpTokens),
  update: mock(async (args: Args) => {
    const found = world.mcpTokens.find((row) => matches(row, args.where));
    if (found) Object.assign(found, args.data);
    return found ?? {};
  }),
  updateMany: record("mcpToken.updateMany"),
};

export const fakeRedis = {
  value: null as string | null,
  get: async () => fakeRedis.value,
  set: async (_key: string, value: string) => {
    fakeRedis.value = value;
    return "OK";
  },
  ttl: async () => -2,
  on: () => fakeRedis,
};
(globalThis as { __redis?: unknown }).__redis = fakeRedis;
