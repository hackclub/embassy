import { beforeEach, describe, expect, test } from "bun:test";
import {
  failures,
  keyId,
  resetStore,
  secret,
  signedRequest,
  store,
} from "../../tests/thesisAdminKit";
import { validate } from "../../tests/contracts/validate.mjs";

const { call, base, errorOf, counter } =
  await import("../../tests/thesisAdminExample");
const { handleThesisRequest } = await import("./dispatch");
const { buildPage, pageWindow } = await import("./pagination");
const { hashBody } = await import("./signing");
const { resetPruneForTests } = await import("./prune");

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret},old:other-secret`;
  resetStore();
  resetPruneForTests();
  counter.executions = 0;
});

describe("validation and pagination", () => {
  test("the first bad field is reported and unknown keys are rejected", async () => {
    const bad = await call(
      signedRequest({
        method: "POST",
        path: `${base}/widgets`,
        body: { name: "ab" },
        idempotencyKey: "idem-valid-01",
      }),
    );
    expect(await errorOf(bad)).toMatchObject({
      status: 400,
      code: "invalid",
      field: "name",
    });
    const unknown = await call(
      signedRequest({
        method: "POST",
        path: `${base}/widgets`,
        body: { name: "abc", extra: 1 },
        idempotencyKey: "idem-valid-02",
      }),
    );
    expect(await errorOf(unknown)).toMatchObject({
      code: "invalid",
      field: "extra",
    });
    const notObject = await call(
      signedRequest({
        method: "POST",
        path: `${base}/widgets`,
        rawBody: "[1]",
        idempotencyKey: "idem-valid-03",
      }),
    );
    expect(await errorOf(notObject)).toMatchObject({
      code: "invalid",
      field: "body",
    });
    const query = await call(
      signedRequest({ path: `${base}/widgets`, query: "limit=500" }),
    );
    expect(await errorOf(query)).toMatchObject({
      code: "invalid",
      field: "limit",
    });
    const unknownQuery = await call(
      signedRequest({ path: `${base}/widgets`, query: "sort=x" }),
    );
    expect(await errorOf(unknownQuery)).toMatchObject({
      code: "invalid",
      field: "sort",
    });
  });

  test("lists answer data, next_cursor and total", async () => {
    const response = await call(
      signedRequest({ path: `${base}/widgets`, query: "limit=1&q=a" }),
    );
    expect(await response.json()).toEqual({
      data: [{ id: "w1", q: "a" }],
      next_cursor: null,
      total: 1,
    });
  });

  test("pages move by an opaque cursor", () => {
    const window = { limit: 2, offset: 4 };
    const page = buildPage(["a", "b", "c"], window, null);
    expect(page.data).toEqual(["a", "b"]);
    expect(page.next_cursor).not.toBeNull();
    expect(
      pageWindow({ limit: 2, cursor: page.next_cursor as string }),
    ).toEqual({ limit: 2, offset: 6 });
    expect(buildPage(["a"], window).next_cursor).toBeNull();
    expect(() => pageWindow({ limit: 2, cursor: "not-a-cursor" })).toThrow();
    const huge = Buffer.from(JSON.stringify({ o: 2 ** 40 })).toString(
      "base64url",
    );
    expect(() => pageWindow({ limit: 2, cursor: huge })).toThrow();
  });
});

describe("idempotency", () => {
  const create = (
    key: string,
    name = "abc",
    extra: Partial<Parameters<typeof signedRequest>[0]> = {},
  ) =>
    signedRequest({
      method: "POST",
      path: `${base}/widgets`,
      body: { name },
      idempotencyKey: key,
      ...extra,
    });

  test("a mutating call without a valid key is 400 on idempotency-key", async () => {
    for (const key of ["", "short", "has spaces here"]) {
      const response = await call(create(key));
      expect(await errorOf(response)).toMatchObject({
        status: 400,
        code: "invalid",
        field: "idempotency-key",
      });
    }
    expect(counter.executions).toBe(0);
  });

  test("a repeat returns the stored response and runs nothing", async () => {
    const first = await call(create("idem-replay-01"));
    expect(first.status).toBe(201);
    expect(first.headers.get("idempotent-replayed")).toBeNull();
    const repeat = await call(create("idem-replay-01"));
    expect(repeat.status).toBe(201);
    expect(repeat.headers.get("idempotent-replayed")).toBe("true");
    expect(await repeat.json()).toEqual({ widget: { name: "abc", count: 0 } });
    expect(counter.executions).toBe(1);
  });

  test("the same key with another body or path is idempotency_conflict", async () => {
    await call(create("idem-conflict-1"));
    expect(
      await errorOf(await call(create("idem-conflict-1", "abd"))),
    ).toMatchObject({ status: 409, code: "idempotency_conflict" });
    const otherPath = signedRequest({
      method: "POST",
      path: `${base}/widgets/u1/ban`,
      idempotencyKey: "idem-conflict-1",
    });
    expect(await errorOf(await call(otherPath))).toMatchObject({
      code: "idempotency_conflict",
    });
    expect(counter.executions).toBe(1);
  });

  test("a replay from another actor, role or pii flag is a conflict", async () => {
    const asSuper = { role: "superadmin", pii: true } as const;
    expect((await call(create("idem-bound-001", "abc", asSuper))).status).toBe(
      201,
    );
    const variants = [
      { actor: "other@example.com", ...asSuper },
      { role: "admin", pii: false },
      { role: "superadmin", pii: false },
    ] as const;
    for (const variant of variants) {
      const replay = await call(create("idem-bound-001", "abc", variant));
      expect(await errorOf(replay)).toMatchObject({
        status: 409,
        code: "idempotency_conflict",
      });
    }
    const same = await call(create("idem-bound-001", "abc", asSuper));
    expect(same.headers.get("idempotent-replayed")).toBe("true");
    expect(counter.executions).toBe(1);
  });

  test("a key still running is in_progress", async () => {
    store.idempotency.push({
      keyId,
      key: "idem-running-1",
      method: "POST",
      path: `${base}/widgets`,
      bodyHash: hashBody(
        new TextEncoder().encode(JSON.stringify({ name: "abc" })),
      ),
      actor: "admin@example.com",
      role: "admin",
      pii: false,
      state: "RUNNING",
      status: null,
      responseBody: null,
      createdAt: new Date(),
    });
    expect(await errorOf(await call(create("idem-running-1")))).toMatchObject({
      status: 409,
      code: "in_progress",
    });
    expect(counter.executions).toBe(0);
  });

  test("a RUNNING row older than ten minutes is reclaimed, a fresh one is not", async () => {
    const row = (key: string, ageMs: number) => ({
      keyId,
      key,
      method: "POST",
      path: `${base}/widgets`,
      bodyHash: hashBody(
        new TextEncoder().encode(JSON.stringify({ name: "abc" })),
      ),
      actor: "admin@example.com",
      role: "admin",
      pii: false,
      state: "RUNNING",
      status: null,
      responseBody: null,
      createdAt: new Date(Date.now() - ageMs),
    });
    store.idempotency.push(row("idem-stuck-001", 11 * 60_000));
    store.idempotency.push(row("idem-young-001", 9 * 60_000));
    expect((await call(create("idem-stuck-001"))).status).toBe(201);
    expect(counter.executions).toBe(1);
    expect(await errorOf(await call(create("idem-young-001")))).toMatchObject({
      status: 409,
      code: "in_progress",
    });
    expect(counter.executions).toBe(1);
  });

  test("keys are scoped to the signing key id", async () => {
    await call(create("idem-scope-001"));
    const other = await call(
      create("idem-scope-001", "abc", { keyId: "old", secret: "other-secret" }),
    );
    expect(other.headers.get("idempotent-replayed")).toBeNull();
    expect(counter.executions).toBe(2);
  });

  test("client errors are stored, an unexpected failure after the handler ran is replayed", async () => {
    const invalid = create("idem-invalid-01", "ab");
    expect((await call(invalid)).status).toBe(400);
    const replay = await call(create("idem-invalid-01", "ab"));
    expect(replay.headers.get("idempotent-replayed")).toBe("true");

    const boom = () =>
      signedRequest({
        method: "POST",
        path: `${base}/widgets/boom`,
        idempotencyKey: "idem-boom-0001",
      });
    const failed = await call(boom());
    expect(await errorOf(failed)).toMatchObject({
      status: 500,
      code: "internal",
      message: "Something went wrong on our side.",
    });
    const retry = await call(boom());
    expect(await errorOf(retry)).toMatchObject({
      status: 500,
      code: "internal",
    });
    expect(retry.headers.get("idempotent-replayed")).toBe("true");
    expect(counter.executions).toBe(1);
  });

  test("a failure flagged as nothing written releases the key for a retry", async () => {
    const early = () =>
      signedRequest({
        method: "POST",
        path: `${base}/widgets/early`,
        idempotencyKey: "idem-early-001",
      });
    expect((await call(early())).status).toBe(500);
    expect(store.idempotency).toHaveLength(0);
    await call(early());
    expect(counter.executions).toBe(2);
  });

  test("a failed finish leaves the key running and a retry never re-runs the handler", async () => {
    failures.idempotencyFinish = true;
    const first = await call(create("idem-blip-0001"));
    expect(first.status).toBe(201);
    failures.idempotencyFinish = false;
    expect(await errorOf(await call(create("idem-blip-0001")))).toMatchObject({
      status: 409,
      code: "in_progress",
    });
    expect(store.idempotency).toHaveLength(1);
    expect(counter.executions).toBe(1);
  });

  test("a stuck RUNNING money route is never taken over", async () => {
    const pay = (key: string) =>
      signedRequest({
        method: "POST",
        path: `${base}/widgets/pay`,
        idempotencyKey: key,
      });
    store.idempotency.push({
      keyId,
      key: "idem-pay-stuck1",
      method: "POST",
      path: `${base}/widgets/pay`,
      bodyHash: hashBody(new Uint8Array()),
      actor: "admin@example.com",
      role: "admin",
      pii: false,
      state: "RUNNING",
      status: null,
      responseBody: null,
      createdAt: new Date(Date.now() - 11 * 60_000),
    });
    expect(await errorOf(await call(pay("idem-pay-stuck1")))).toMatchObject({
      status: 409,
      code: "in_progress",
    });
    expect(store.idempotency).toHaveLength(1);
    expect(counter.executions).toBe(0);
  });

  test("GET calls need no key and are never stored", async () => {
    expect(
      (await call(signedRequest({ path: `${base}/widgets` }))).status,
    ).toBe(200);
    expect(store.idempotency).toHaveLength(0);
  });
});

describe("capabilities", () => {
  test("validates against the contract and lists registered modules", async () => {
    const response = await call(
      signedRequest({ path: `${base}/capabilities`, role: "reviewer" }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      modules: { key: string }[];
      currency: unknown;
      program: string;
    };
    expect(validate("admin-api-v1#/$defs/capabilities", body)).toEqual([]);
    expect(body.program).toBe("embassy");
    expect(body.currency).toEqual({
      unit: "stamps",
      label: "stamps",
      precision: 0,
      usd_per_unit_cents: 45,
    });
    expect(body.modules.map((module) => module.key)).toEqual([
      "widgets",
      "extras",
    ]);
    expect(body.modules[0]).toMatchObject({
      actions: ["list", "create", "ban", "delete"],
      superadmin: ["delete"],
      statuses: ["new", "old"],
    });
  });

  test("the shipped registry answers a valid body too", async () => {
    const response = await handleThesisRequest(
      signedRequest({ path: `${base}/capabilities` }),
    );
    expect(
      validate("admin-api-v1#/$defs/capabilities", await response.json()),
    ).toEqual([]);
  });
});

describe("query parsing matches the signed bytes", () => {
  test("a plus is a literal plus, not a space", async () => {
    const response = await call(
      signedRequest({ path: `${base}/widgets`, query: "q=a+b" }),
    );
    expect(await response.json()).toMatchObject({ data: [{ q: "a+b" }] });
  });
});
