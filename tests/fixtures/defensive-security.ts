import { expect, mock } from "bun:test";
import { Prisma } from "../../generated/prisma/client";

const mode = process.argv[2];
if (mode === "retention") {
  const statements: { sql: string; values: unknown[] }[] = [];
  let scrubbedCount = 2;
  let failScrub = false;
  let logPurges = 0;
  const prisma = {
    passportOrder: { findMany: async () => [{ id: "one" }, { id: "two" }], updateMany: async () => ({ count: 2 }) },
    passportRecipient: { updateMany: async () => ({ count: 2 }) },
    $transaction: async (operations: Promise<unknown>[]) => Promise.all(operations),
    $executeRawUnsafe: async () => 2,
    $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
      const rendered = Prisma.sql(parts as unknown as TemplateStringsArray, ...(values as never[]));
      statements.push({ sql: rendered.text, values: rendered.values });
      if (failScrub) throw new Error("scrub failed");
      return [{ count: scrubbedCount }];
    },
    auditLog: { deleteMany: async () => { logPurges++; return { count: 3 }; } },
    emailDelivery: { deleteMany: async () => { logPurges++; return { count: 4 }; } },
  };
  mock.module("../../lib/prisma", () => ({ prisma }));
  const { runRetentionPurge, SCRUB_STATES, RETENTION_PURGE_BATCH } = await import("../../lib/services/retention");
  expect(await runRetentionPurge()).toEqual({ auditPurged: 3, emailPurged: 4, recipientPiiScrubbed: 2 });
  expect(statements).toHaveLength(1);
  const { sql, values } = statements[0]!;
  expect(values.some((value) => value instanceof Date)).toBe(true);
  expect(sql).toMatch(/FOR UPDATE OF o SKIP LOCKED/i);
  expect(sql).toContain('"currentState"');
  expect(sql).toContain('"updatedAt" <');
  expect(values.slice(0, 3)).toEqual(SCRUB_STATES);
  expect(sql).toMatch(/LIMIT \$5/i);
  expect(values[4]).toBe(RETENTION_PURGE_BATCH);
  expect(sql).toContain('o."recipientTokenHash" IS NOT NULL');
  expect(sql).toContain('o."createdByUserId" IS NOT NULL');
  expect(sql).toContain('"createdByUserId" = NULL');
  expect(sql).toContain('FROM "PassportRecipient"');
  expect(sql).toContain('FROM "Shipment"');
  expect(sql).toContain('"recipientToken" = NULL');
  expect(sql).toContain('"recipientTokenHash" = NULL');
  expect(sql).toContain('UPDATE "PassportRecipient"');
  expect(sql).toMatch(/"email" = 'purged-' \|\| r\."id" \|\| '@retention.invalid'/);
  expect(sql).toContain('UPDATE "Shipment"');
  expect(sql).toContain('"recipientEmail" = NULL');
  scrubbedCount = 0;
  expect((await runRetentionPurge()).recipientPiiScrubbed).toBe(0);
  const purgesBeforeFailure = logPurges;
  failScrub = true;
  await expect(runRetentionPurge()).rejects.toThrow("scrub failed");
  expect(logPurges).toBe(purgesBeforeFailure);
} else if (mode === "sentry") {
  type Hook = (event: Record<string, unknown>) => unknown;
  const configs: Record<string, unknown>[] = [];
  mock.module("@sentry/nextjs", () => ({
    init: (options: Record<string, unknown>) => configs.push(options),
    captureRouterTransitionStart: () => {},
  }));
  mock.module("../../lib/analytics-consent", () => ({ hasAnalyticsConsent: () => true }));
  process.env.SENTRY_DSN = "https://public@example.invalid/1";
  const { initSentry } = await import("../../lib/sentry");
  initSentry();
  await import("../../instrumentation-client");
  expect(configs).toHaveLength(2);
  for (const config of configs) {
    // SDK v11 renamed `sendDefaultPii` to `dataCollection.userInfo` (and
    // removed the old key from the options type). Assert the v11 form: the
    // redacted-by-default posture is unchanged, only the key moved.
    expect(config.dataCollection).toMatchObject({ userInfo: false });
    for (const hook of ["beforeSend", "beforeSendTransaction", "beforeBreadcrumb", "beforeSendSpan"]) {
      expect(typeof config[hook]).toBe("function");
      const result = (config[hook] as Hook)({
        message: "GET https://alice:password@example.test/track/magic-secret?code=oauth-secret#fragment-secret",
        request: { data: "private payload", headers: { Authorization: "Bearer bearer-secret" } },
        exception: { values: [{ value: "Failure /recipient/magic-secret", type: "Error" }] },
        spans: [{ description: "GET /track/magic-secret", data: { "http.url": "/recipient/magic-secret?code=oauth-secret" } }],
      });
      const serialized = JSON.stringify(result);
      for (const secret of ["alice", "password", "magic-secret", "oauth-secret", "fragment-secret", "private payload", "bearer-secret"]) {
        expect(serialized).not.toContain(secret);
      }
    }
  }
} else {
  throw new Error(`Unknown test mode: ${mode}`);
}
