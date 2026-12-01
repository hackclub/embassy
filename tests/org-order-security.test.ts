import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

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
