import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("every credit movement leaves an audit row carrying its amount", async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      fileURLToPath(new URL("./fixtures/credits-audit.ts", import.meta.url)),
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
    stdout: "Credit audit checks passed\n",
  });
});