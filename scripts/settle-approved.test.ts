import { expect, test } from "bun:test";

test("--valid-zine refuses to run without an image address", () => {
  const run = Bun.spawnSync([process.execPath, `${import.meta.dir}/settle-approved.ts`, "ship1", "--valid-zine"], {
    env: {
      ...process.env,
      R2_PUBLIC_URL: "",
      AUTH_URL: "",
      DATABASE_URL: "postgresql://placeholder:5432/placeholder",
    },
  });
  expect(run.exitCode).toBe(1);
  expect(run.stderr.toString()).toContain("Nothing was paid.");
});
