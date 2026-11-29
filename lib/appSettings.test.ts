import { describe, expect, test } from "bun:test";
import { getZineBonusEnabled, setZineBonusEnabled } from "./appSettings";

function clientWith(row: { zineBonusEnabled: boolean } | null) {
  const upserts: unknown[] = [];
  const client = {
    appSetting: {
      findUnique: async () => row,
      upsert: async (args: unknown) => upserts.push(args),
    },
  } as never;
  return { client, upserts };
}

describe("zine bonus setting", () => {
  test("defaults to on when no row exists", async () => {
    expect(await getZineBonusEnabled(clientWith(null).client)).toBe(true);
  });

  test("reads the stored value", async () => {
    expect(await getZineBonusEnabled(clientWith({ zineBonusEnabled: false }).client)).toBe(false);
  });

  test("upserts the single default row", async () => {
    const { client, upserts } = clientWith(null);
    await setZineBonusEnabled(false, client);
    expect(upserts).toEqual([
      {
        where: { id: "default" },
        create: { id: "default", zineBonusEnabled: false },
        update: { zineBonusEnabled: false },
      },
    ]);
  });
});
