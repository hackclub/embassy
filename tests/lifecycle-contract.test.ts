import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("the thesis webhook settles every golden lifecycle delivery the way the contract says", async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      fileURLToPath(
        new URL("./fixtures/lifecycle-contract-delivery.ts", import.meta.url),
      ),
    ],
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: {
        ...process.env,
        DATABASE_URL: "",
        REDIS_URL: "",
        FEATURE_ARI: "false",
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
  expect({ code, stderr, stdout }).toEqual({
    code: 0,
    stderr: "",
    stdout: "Lifecycle contract checks passed\n",
  });
});
