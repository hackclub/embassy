import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

// Keep module mocks in their own process so they cannot replace dependencies
// used by other suites. The fixture mocks every DB/network boundary before import.
test("organizer authorization and atomic order regression checks", async () => {
  const child = Bun.spawn([process.execPath, fileURLToPath(new URL("./fixtures/org-order-security.ts", import.meta.url))], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: { ...process.env, DATABASE_URL: "", REDIS_URL: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect({ code, stderr, stdout }).toEqual({ code: 0, stderr: "", stdout: "Security checks passed\n" });
});
