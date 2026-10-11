import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

async function run(fixture: string, done: string): Promise<{ code: number; stderr: string; stdout: string }> {
  const child = Bun.spawn(
    [process.execPath, fileURLToPath(new URL(`./fixtures/${fixture}`, import.meta.url))],
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: { ...process.env, DATABASE_URL: "", REDIS_URL: "", FEATURE_ARI: "false" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  expect({ fixture, code, stderr, stdout }).toEqual({ fixture, code: 0, stderr: "", stdout: `${done}\n` });
  return { code, stderr, stdout };
}

test("the ari webhook records only the deliveries it applied, and says so when it cannot", async () => {
  await run("ari-webhook-delivery.ts", "Ari webhook delivery checks passed");
});

test("the ari sync job logs each rejection exactly once", async () => {
  await run("ari-sync.ts", "Ari sync checks passed");
});
