import { beforeEach, describe, expect, test } from "bun:test";
import {
  keyId,
  resetStore,
  secret,
  signedRequest,
  store,
  freshNonce,
  ipLimit,
} from "../../tests/thesisAdminKit";

const { call, base, errorOf, counter } =
  await import("../../tests/thesisAdminExample");
const { resetPruneForTests } = await import("./prune");

beforeEach(() => {
  process.env.THESIS_ADMIN_SECRETS = `${keyId}:${secret},old:other-secret`;
  resetStore();
  resetPruneForTests();
  counter.executions = 0;
});

describe("signing checks and their order", () => {
  test("blank secrets answer 404 with an empty body, before anything else", async () => {
    process.env.THESIS_ADMIN_SECRETS = "";
    const response = await call(
      new Request(`http://embassy.test${base}/capabilities`),
    );
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });

  test("missing headers are 401 unauthorized", async () => {
    const response = await call(
      new Request(`http://embassy.test${base}/capabilities`),
    );
    expect(await errorOf(response)).toMatchObject({
      status: 401,
      code: "unauthorized",
    });
  });

  test("a malformed header is 401 unauthorized", async () => {
    const request = signedRequest({ path: `${base}/capabilities` });
    request.headers.set("x-thesis-role", "owner");
    expect(await errorOf(await call(request))).toMatchObject({
      status: 401,
      code: "unauthorized",
    });
    const bad = signedRequest({ path: `${base}/capabilities` });
    bad.headers.set("x-thesis-signature", "v1=nothex");
    expect(await errorOf(await call(bad))).toMatchObject({
      code: "unauthorized",
    });
  });

  test("an unknown key id answers exactly like a wrong signature", async () => {
    const unknown = await call(
      signedRequest({ path: `${base}/capabilities`, keyId: "nokey" }),
    );
    const wrong = await call(
      signedRequest({ path: `${base}/capabilities`, secret: "wrong" }),
    );
    expect(unknown.status).toBe(401);
    expect(unknown.status).toBe(wrong.status);
    expect(await unknown.text()).toBe(await wrong.text());
    expect(
      await errorOf(
        await call(
          signedRequest({ path: `${base}/capabilities`, keyId: "nokey" }),
        ),
      ),
    ).toMatchObject({
      code: "bad_signature",
    });
  });

  test("a caller over the per-ip quota is refused before any signature work", async () => {
    ipLimit.blocked = true;
    const response = await call(
      signedRequest({ path: `${base}/capabilities` }),
    );
    expect(await errorOf(response)).toMatchObject({
      status: 429,
      code: "rate_limited",
    });
    expect(response.headers.get("retry-after")).not.toBeNull();
    expect(store.nonces).toHaveLength(0);
  });

  test("stale timestamps are rejected before the signature is checked", async () => {
    const old = Math.floor(Date.now() / 1000) - 301;
    const response = await call(
      signedRequest({
        path: `${base}/capabilities`,
        timestamp: old,
        secret: "wrong",
      }),
    );
    expect(await errorOf(response)).toMatchObject({
      status: 401,
      code: "stale_timestamp",
    });
  });

  test("a wrong secret, a changed body and a changed query are bad_signature", async () => {
    const wrong = await call(
      signedRequest({ path: `${base}/capabilities`, secret: "wrong" }),
    );
    expect(await errorOf(wrong)).toMatchObject({
      status: 401,
      code: "bad_signature",
    });

    const tampered = signedRequest({
      method: "POST",
      path: `${base}/widgets`,
      body: { name: "abc" },
      idempotencyKey: "idem-tamper-1",
    });
    const forged = new Request(tampered.url, {
      method: "POST",
      headers: tampered.headers,
      body: JSON.stringify({ name: "abd" }),
    });
    expect(await errorOf(await call(forged))).toMatchObject({
      code: "bad_signature",
    });

    const query = signedRequest({ path: `${base}/widgets`, query: "q=a" });
    const moved = new Request(`${query.url}b`, { headers: query.headers });
    expect(await errorOf(await call(moved))).toMatchObject({
      code: "bad_signature",
    });
    expect(store.nonces).toHaveLength(0);
  });

  test("a nonce is stored only after the signature verifies, then replays are 401", async () => {
    const nonce = freshNonce();
    const first = await call(
      signedRequest({ path: `${base}/capabilities`, nonce }),
    );
    expect(first.status).toBe(200);
    expect(store.nonces).toHaveLength(1);
    const second = await call(
      signedRequest({ path: `${base}/capabilities`, nonce }),
    );
    expect(await errorOf(second)).toMatchObject({
      status: 401,
      code: "replayed",
    });
    const otherKey = await call(
      signedRequest({
        path: `${base}/capabilities`,
        nonce,
        keyId: "old",
        secret: "other-secret",
      }),
    );
    expect(otherKey.status).toBe(200);
  });

  test("an expired nonce row does not block reuse", async () => {
    const nonce = freshNonce();
    store.nonces.push({
      keyId,
      nonce,
      createdAt: new Date(Date.now() - 700_000),
    });
    expect(
      (await call(signedRequest({ path: `${base}/capabilities`, nonce })))
        .status,
    ).toBe(200);
  });

  test("pii=1 without superadmin is 403 even for capabilities", async () => {
    const response = await call(
      signedRequest({ path: `${base}/capabilities`, role: "admin", pii: true }),
    );
    expect(await errorOf(response)).toMatchObject({
      status: 403,
      code: "forbidden",
    });
    const allowed = await call(
      signedRequest({
        path: `${base}/capabilities`,
        role: "superadmin",
        pii: true,
      }),
    );
    expect(allowed.status).toBe(200);
  });
});
