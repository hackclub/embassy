import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

test("waitlist privacy and abuse checks", async () => {
  const child = Bun.spawn([process.execPath, "--no-env-file", fileURLToPath(new URL("./fixtures/waitlist-security.ts", import.meta.url))], {
    stdout: "pipe", stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  expect({ code, stdout, stderr }).toEqual({ code: 0, stdout: "Waitlist checks passed\n", stderr: "" });
});
