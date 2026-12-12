import { beforeEach, describe, expect, test } from "bun:test";
import {
  keyId,
  resetStore,
  secret,
  signedRequest,
  store,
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

describe("routing and authorization", () => {
  test("unknown paths are 404, disabled modules and undeclared actions are 422", async () => {
    expect(
      await errorOf(await call(signedRequest({ path: `${base}/nope` }))),
    ).toMatchObject({ status: 404, code: "not_found" });
    expect(
      await errorOf(await call(signedRequest({ path: `${base}/journals` }))),
    ).toMatchObject({ status: 422, code: "unsupported" });
    expect(
      await errorOf(await call(signedRequest({ path: `${base}/extras` }))),
    ).toMatchObject({ status: 422, code: "unsupported" });
  });

  test("reviewers get 403 everywhere except capabilities", async () => {
    expect(
      (
        await call(
          signedRequest({ path: `${base}/capabilities`, role: "reviewer" }),
        )
      ).status,
    ).toBe(200);
    expect(
      await errorOf(
        await call(
          signedRequest({ path: `${base}/widgets`, role: "reviewer" }),
        ),
      ),
    ).toMatchObject({ status: 403, code: "forbidden" });
  });

  test("system can read but not write", async () => {
    expect(
      (
        await call(
          signedRequest({
            path: `${base}/widgets`,
            role: "system",
            actor: "system",
          }),
        )
      ).status,
    ).toBe(200);
    const write = await call(
      signedRequest({
        method: "POST",
        path: `${base}/widgets`,
        body: { name: "abc" },
        role: "system",
        actor: "system",
        idempotencyKey: "idem-system-1",
      }),
    );
    expect(await errorOf(write)).toMatchObject({ status: 403 });
    expect(counter.executions).toBe(0);
  });

  test("admin is blocked from superadmin actions, superadmin is not", async () => {
    const asAdmin = await call(
      signedRequest({
        method: "DELETE",
        path: `${base}/widgets/w1`,
        idempotencyKey: "idem-delete-1",
      }),
    );
    expect(await errorOf(asAdmin)).toMatchObject({
      status: 403,
      code: "forbidden",
    });
    const asSuper = await call(
      signedRequest({
        method: "DELETE",
        path: `${base}/widgets/w1`,
        role: "superadmin",
        idempotencyKey: "idem-delete-2",
      }),
    );
    expect(asSuper.status).toBe(200);
  });

  test("access comes from the claims, not from an embassy user row", async () => {
    const response = await call(
      signedRequest({ path: `${base}/widgets`, actor: "stranger@example.com" }),
    );
    expect(response.status).toBe(200);
  });

  test("self-action guard matches the actor by slack id or email", async () => {
    store.users.push({
      id: "user_1",
      slackId: "U0SELF001",
      email: "self@example.com",
    });
    const bySlack = await call(
      signedRequest({
        method: "POST",
        path: `${base}/widgets/user_1/ban`,
        actorSlackId: "U0SELF001",
        idempotencyKey: "idem-self-001",
      }),
    );
    expect(await errorOf(bySlack)).toMatchObject({
      status: 409,
      code: "conflict",
      message: "You cannot ban yourself.",
    });
    const byEmail = await call(
      signedRequest({
        method: "POST",
        path: `${base}/widgets/user_1/ban`,
        actor: "self@example.com",
        idempotencyKey: "idem-self-002",
      }),
    );
    expect(byEmail.status).toBe(409);
    const other = await call(
      signedRequest({
        method: "POST",
        path: `${base}/widgets/user_2/ban`,
        actor: "self@example.com",
        idempotencyKey: "idem-self-003",
      }),
    );
    expect(other.status).toBe(200);
  });

  test("audit entries name the resolved user and carry via thesis, never a raw email", async () => {
    store.users.push({
      id: "user_1",
      slackId: "U0SELF001",
      email: "self@example.com",
    });
    await call(
      signedRequest({
        method: "POST",
        path: `${base}/widgets/user_9/ban`,
        actorSlackId: "U0SELF001",
        idempotencyKey: "idem-audit-01",
      }),
    );
    await call(
      signedRequest({
        method: "POST",
        path: `${base}/widgets/user_9/ban`,
        actor: "ghost@example.com",
        idempotencyKey: "idem-audit-02",
      }),
    );
    const [resolved, unresolved] = store.audits as {
      actor: string;
      actorType: string;
      afterValue: Record<string, unknown>;
    }[];
    expect(resolved?.actor).toBe("user_1");
    expect(resolved?.actorType).toBe("API");
    expect(resolved?.afterValue).toMatchObject({
      via: "thesis",
      thesisKeyId: keyId,
      thesisActorSlackId: "U0SELF001",
    });
    expect(unresolved?.actor.startsWith("sha256:")).toBe(true);
    expect(JSON.stringify(store.audits)).not.toContain("ghost@example.com");
  });
});
