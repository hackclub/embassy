import { mock } from "bun:test";
import { sign } from "./contracts/validate.mjs";

export const secret = "tas_test_secret_for_unit_tests_only";
export const keyId = "k2026a";

export interface Store {
  nonces: { keyId: string; nonce: string; createdAt: Date }[];
  idempotency: Record<string, unknown>[];
  users: { id: string; slackId: string | null; email: string | null }[];
  audits: Record<string, unknown>[];
  userSelects: unknown[];
}

export const store: Store = {
  nonces: [],
  idempotency: [],
  users: [],
  audits: [],
  userSelects: [],
};

export const failures = { idempotencyFinish: false };

export const ipLimit = { blocked: false };

export function resetStore(): void {
  ipLimit.blocked = false;
  failures.idempotencyFinish = false;
  store.nonces = [];
  store.idempotency = [];
  store.users = [];
  store.audits = [];
  store.userSelects = [];
}

function uniqueError(): Error {
  return Object.assign(new Error("unique"), { code: "P2002" });
}

type Row = Record<string, unknown>;

export const db = {
  thesisAdminNonce: {
    deleteMany: async ({
      where,
    }: {
      where: { createdAt: { lt: Date }; keyId?: string; nonce?: string };
    }) => {
      const before = store.nonces.length;
      store.nonces = store.nonces.filter(
        (row) =>
          !(
            row.createdAt < where.createdAt.lt &&
            (where.keyId === undefined || row.keyId === where.keyId) &&
            (where.nonce === undefined || row.nonce === where.nonce)
          ),
      );
      return { count: before - store.nonces.length };
    },
    create: async ({
      data,
    }: {
      data: { keyId: string; nonce: string; createdAt: Date };
    }) => {
      if (
        store.nonces.some(
          (row) => row.keyId === data.keyId && row.nonce === data.nonce,
        )
      )
        throw uniqueError();
      store.nonces.push(data);
      return data;
    },
  },
  thesisAdminIdempotency: {
    deleteMany: async ({ where }: { where: Row }) => {
      const before = store.idempotency.length;
      const olderThan = (row: Row, clause: Row) =>
        (clause.state === undefined || row.state === clause.state) &&
        (row.createdAt as Date) < (clause.createdAt as { lt: Date }).lt;
      store.idempotency = store.idempotency.filter((row) => {
        const age = where.OR
          ? (where.OR as Row[]).some((clause) => olderThan(row, clause))
          : where.createdAt === undefined || olderThan(row, where);
        const matches =
          (where.keyId === undefined || row.keyId === where.keyId) &&
          (where.key === undefined || row.key === where.key) &&
          age;
        return !matches;
      });
      return { count: before - store.idempotency.length };
    },
    create: async ({ data }: { data: Row }) => {
      if (
        store.idempotency.some(
          (row) => row.keyId === data.keyId && row.key === data.key,
        )
      )
        throw uniqueError();
      store.idempotency.push({
        state: "RUNNING",
        status: null,
        responseBody: null,
        ...data,
      });
      return data;
    },
    findUnique: async ({
      where,
    }: {
      where: { keyId_key: { keyId: string; key: string } };
    }) =>
      store.idempotency.find(
        (row) =>
          row.keyId === where.keyId_key.keyId &&
          row.key === where.keyId_key.key,
      ) ?? null,
    update: async ({
      where,
      data,
    }: {
      where: { keyId_key: { keyId: string; key: string } };
      data: Row;
    }) => {
      if (failures.idempotencyFinish) throw new Error("connection reset");
      const row = store.idempotency.find(
        (entry) =>
          entry.keyId === where.keyId_key.keyId &&
          entry.key === where.keyId_key.key,
      );
      if (!row) throw new Error("missing");
      Object.assign(row, data);
      return row;
    },
  },
  user: {
    findUnique: async ({
      where,
      select,
    }: {
      where: { slackId: string };
      select: unknown;
    }) => {
      store.userSelects.push(select);
      return store.users.find((user) => user.slackId === where.slackId) ?? null;
    },
    findFirst: async ({
      where,
      select,
    }: {
      where: { email: { equals: string } };
      select: unknown;
    }) => {
      store.userSelects.push(select);
      return (
        store.users.find(
          (user) =>
            user.email?.toLowerCase() === where.email.equals.toLowerCase(),
        ) ?? null
      );
    },
  },
  auditLog: {
    create: async ({ data }: { data: Row }) => {
      store.audits.push(data);
      return data;
    },
  },
};

mock.module("@/lib/prisma", () => ({ prisma: db }));
mock.module("@/lib/rate-limit", () => ({
  RATE_LIMITS: {
    orders: { limit: 10, windowMs: 60_000 },
    thesisAdminIp: { windowMs: 60_000, maxRequests: 600, keyPrefix: "ip" },
  },
  rateLimit: async () => ({
    allowed: !ipLimit.blocked,
    remaining: 1,
    resetTime: Date.now() + 30_000,
    totalRequests: 1,
  }),
  rateLimitIdentifier: async () => ({
    allowed: true,
    remaining: 1,
    resetTime: Date.now() + 1000,
    totalRequests: 1,
  }),
}));
mock.module("@/lib/slack-avatar", () => ({
  slackAvatarUrl: (slackId: string | null) =>
    slackId ? `https://avatars.test/${slackId}` : null,
  fetchSlackDisplayName: async (slackId: string | null) =>
    slackId === "U0NAMED01" ? "ada" : null,
}));

export interface SignedOptions {
  method?: string;
  path: string;
  query?: string;
  body?: unknown;
  role?: "superadmin" | "admin" | "reviewer" | "system";
  pii?: boolean;
  actor?: string;
  actorSlackId?: string;
  idempotencyKey?: string;
  nonce?: string;
  timestamp?: number;
  keyId?: string;
  secret?: string;
  rawBody?: string;
}

let nonceCounter = 0;

export function freshNonce(): string {
  nonceCounter += 1;
  return `nonce-${String(nonceCounter).padStart(16, "0")}`;
}

export function signedRequest(options: SignedOptions): Request {
  const method = options.method ?? "GET";
  const body =
    options.rawBody ??
    (options.body === undefined ? "" : JSON.stringify(options.body));
  const signing = {
    timestamp: options.timestamp ?? Math.floor(Date.now() / 1000),
    nonce: options.nonce ?? freshNonce(),
    method,
    path: options.path,
    query: options.query ?? "",
    keyId: options.keyId ?? keyId,
    actor: options.actor ?? "admin@example.com",
    actorSlackId: options.actorSlackId ?? "",
    role: options.role ?? "admin",
    pii: options.pii ?? false,
    idempotencyKey: options.idempotencyKey ?? "",
    body,
  };
  const headers: Record<string, string> = {
    "x-thesis-key-id": signing.keyId,
    "x-thesis-timestamp": String(signing.timestamp),
    "x-thesis-nonce": signing.nonce,
    "x-thesis-actor": signing.actor,
    "x-thesis-actor-slack-id": signing.actorSlackId,
    "x-thesis-role": signing.role,
    "x-thesis-pii": signing.pii ? "1" : "0",
    "x-thesis-signature": sign(options.secret ?? secret, signing),
    "content-type": "application/json",
  };
  if (signing.idempotencyKey)
    headers["idempotency-key"] = signing.idempotencyKey;
  const url = `http://embassy.test${options.path}${options.query ? `?${options.query}` : ""}`;
  return new Request(url, {
    method,
    headers,
    body: method === "GET" ? undefined : body,
  });
}
