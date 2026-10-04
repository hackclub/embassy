import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

// Module mocks replace process-wide state, so the fixture runs in its own
// process (the same reason tests/org-order-security.test.ts does).
test("passport batch tools are org-scoped", async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      fileURLToPath(new URL("./fixtures/passport-batch-scope.ts", import.meta.url)),
    ],
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: { ...process.env, DATABASE_URL: "", REDIS_URL: "" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect({ code, stderr, stdout }).toEqual({
    code: 0,
    stderr: "",
    stdout: "Passport batch org-scope checks passed\n",
  });
});