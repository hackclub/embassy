import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("a failing apiKeyLastUsed write is logged, in an isolated mock process", async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      "test",
      fileURLToPath(new URL("./fixtures/ysws-api-key-last-used.ts", import.meta.url)),
    ],
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: {
        ...process.env,
        DATABASE_URL: "postgresql://audit:audit@127.0.0.1:9/audit",
        REDIS_URL: "redis://127.0.0.1:9",
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect({ code, output: code ? stdout + stderr : "" }).toEqual({
    code: 0,
    output: "",
  });
});