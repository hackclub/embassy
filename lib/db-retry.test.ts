import { describe, expect, it } from "bun:test";
import {
  isTransientDbError,
  isRetryableOperation,
  isUniqueViolation,
  withDbRetry,
} from "./db-retry";

describe("isTransientDbError", () => {
  it("recognises the prisma codes for a database that went away", () => {
    for (const code of ["P1001", "P1002", "P1008", "P1017", "P2024"]) {
      expect(isTransientDbError(Object.assign(new Error("x"), { code }))).toBe(true);
    }
  });

  it("recognises the node-postgres connection messages", () => {
    expect(
      isTransientDbError(new Error("Connection terminated due to connection timeout")),
    ).toBe(true);
    expect(isTransientDbError(new Error("Connection terminated unexpectedly"))).toBe(true);
    expect(
      isTransientDbError(new Error("Can't reach database server at 10.0.0.1:5432")),
    ).toBe(true);
  });

  it("leaves a real query error alone", () => {
    expect(
      isTransientDbError(
        Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
      ),
    ).toBe(false);
    expect(isTransientDbError(new Error("Invalid `prisma.user.create()` invocation"))).toBe(
      false,
    );
    expect(isTransientDbError(null)).toBe(false);
    expect(isTransientDbError("Connection terminated")).toBe(false);
  });
});

describe("withDbRetry", () => {
  it("retries a transient failure and returns the value", async () => {
    let calls = 0;
    const value = await withDbRetry(
      async () => {
        calls++;
        if (calls < 3) throw Object.assign(new Error("gone"), { code: "P1001" });
        return "ok";
      },
      { baseDelayMs: 1 },
    );
    expect(value).toBe("ok");
    expect(calls).toBe(3);
  });

  it("rethrows a non-transient failure on the first attempt", async () => {
    let calls = 0;
    const failure = Object.assign(new Error("bad input"), { code: "P2000" });
    await expect(
      withDbRetry(
        async () => {
          calls++;
          throw failure;
        },
        { baseDelayMs: 1 },
      ),
    ).rejects.toBe(failure);
    expect(calls).toBe(1);
  });

  it("gives up after the attempt budget and rethrows the last error", async () => {
    let calls = 0;
    await expect(
      withDbRetry(
        async () => {
          calls++;
          throw Object.assign(new Error("still gone"), { code: "P1001" });
        },
        { attempts: 2, baseDelayMs: 1 },
      ),
    ).rejects.toThrow("still gone");
    expect(calls).toBe(2);
  });
});

describe("isRetryableOperation", () => {
  it("retries reads only", () => {
    expect(isRetryableOperation("findMany")).toBe(true);
    expect(isRetryableOperation("findUnique")).toBe(true);
    expect(isRetryableOperation("count")).toBe(true);
    expect(isRetryableOperation("create")).toBe(false);
    expect(isRetryableOperation("update")).toBe(false);
    expect(isRetryableOperation("deleteMany")).toBe(false);
  });
});

describe("isUniqueViolation", () => {
  it("recognises prisma and postgres unique violations", () => {
    expect(isUniqueViolation({ code: "P2002" })).toBe(true);
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
  });

  it("ignores other errors and non-objects", () => {
    expect(isUniqueViolation({ code: "P2025" })).toBe(false);
    expect(isUniqueViolation(new Error("boom"))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation("P2002")).toBe(false);
  });
});
