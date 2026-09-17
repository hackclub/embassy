import { describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";

// Each fixture has its own module registry. Prisma/Sentry mocks cannot leak to
// unrelated suites and no real database, Redis or telemetry client is loaded.
describe("defensive security integration", () => {
  for (const mode of ["retention", "sentry"]) {
    it(`${mode} uses the safe boundary`, async () => {
      const child = Bun.spawn([process.execPath, fileURLToPath(new URL("./fixtures/defensive-security.ts", import.meta.url)), mode], {
        env: { ...process.env, DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/unused", REDIS_URL: "redis://127.0.0.1:1", NODE_ENV: "test" },
        stdout: "pipe",
        stderr: "pipe",
      });
      const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
      expect(stderr).toBe("");
      expect(exit).toBe(0);
    });
  }
});
