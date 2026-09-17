import { expect, mock } from "bun:test";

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
      statements.push({ sql: parts.join("?"), values });
      if (failScrub) throw new Error("scrub failed");
      return [{ count: scrubbedCount }];
    },
    auditLog: { deleteMany: async () => { logPurges++; return { count: 3 }; } },
    emailDelivery: { deleteMany: async () => { logPurges++; return { count: 4 }; } },
  };
  mock.module("../../lib/prisma", () => ({ prisma }));
  const { runRetentionPurge } = await import("../../lib/services/retention");
  expect(await runRetentionPurge()).toEqual({ auditPurged: 3, emailPurged: 4, recipientPiiScrubbed: 2 });
  // One statement is the atomic boundary: no token/hash or child updates may
  // escape it, and eligibility must be checked while locking the order rows.
  expect(statements).toHaveLength(1);
  const { sql, values } = statements[0]!;
  expect(values.some((value) => value instanceof Date)).toBe(true);
  expect(sql).toMatch(/FOR UPDATE OF o SKIP LOCKED/i);
  expect(sql).toContain('"currentState"');
  expect(sql).toContain('"updatedAt" <');
  expect(sql).toContain("'DELIVERED', 'CANCELLED', 'ERROR'");
  expect(sql).toMatch(/LIMIT 1000/i);
  expect(sql).toContain('o."recipientTokenHash" IS NOT NULL');
  // Some order entry points store the recipient identity in the creator link.
  // It must make otherwise-anonymised orders eligible and be cleared atomically.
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
    expect(config.sendDefaultPii).toBe(false);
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
