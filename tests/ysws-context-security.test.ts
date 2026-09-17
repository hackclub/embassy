import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("YSWS tenant checks in an isolated mock process", async () => {
  const child = Bun.spawn([process.execPath, "--no-env-file", "test", fileURLToPath(new URL("./fixtures/ysws-context-security.ts", import.meta.url))], {
    env: { PATH: process.env.PATH, DATABASE_URL: "postgresql://audit:audit@127.0.0.1:9/audit", REDIS_URL: "redis://127.0.0.1:9" },
    stdout: "pipe", stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  expect({ code, output: code ? stdout + stderr : "" }).toEqual({ code: 0, output: "" });
});
