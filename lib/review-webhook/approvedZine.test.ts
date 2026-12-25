import { beforeEach, describe, expect, mock, test } from "bun:test";

type Row = Record<string, unknown>;

const base = "https://cdn.example.test";
process.env.R2_PUBLIC_URL = base;
const zineBy = (uploader: string) => `${base}/zines/${uploader}/${"0".repeat(32)}.webp`;

let zineUrl: string | null;
let bonusOn: boolean;
let rows: Map<string, Row>;
const credits: Row[] = [];

const tx = {
  project: {
    findUnique: async () => ({
      zineUrl,
      userId: "maker",
      members: [{ userId: "maker" }, { userId: "mate" }],
    }),
  },
  submission: {
    update: async ({ where, data }: { where: { id: string }; data: Row }) =>
      Object.assign(rows.get(where.id)!, data),
  },
};

mock.module("@/lib/prisma", () => ({ prisma: {} }));
mock.module("@/lib/appSettings", () => ({ getZineBonusEnabled: async () => bonusOn }));
mock.module("@/lib/services/credits.service", () => ({
  addCredits: async (input: Row) => {
    credits.push(input);
  },
}));
const realCap = await import("@/lib/reshipCap");
mock.module("@/lib/reshipCap", () => ({ ...realCap, awardHourLimit: async () => null }));
mock.module("@/lib/shipLinks", () => ({ publishShipLinks: async () => undefined }));

const { applyApproved } = await import("./approved");
const { unmarkedZineNote } = await import("@/lib/zineBonus");
const warnings: Row[] = [];

function approve(id: string, hours: number, ticked = true) {
  const event = {
    event: "review.approved",
    id: "ari-1",
    external_id: "s1",
    collaborators: [],
    review: {
      approved_hours: hours,
      note_to_maker: "nice",
      fields: [{ key: "valid_zine", type: "checkbox", value: ticked }],
      justification: null,
    },
  };
  const context = {
    source: {},
    label: "Ari",
    log: { warn: (entry: Row) => warnings.push(entry), error: () => {}, info: () => {} },
    delivered: {},
    sync: {},
    teammate: null,
  };
  return applyApproved(tx as never, event as never, rows.get(id) as never, context as never);
}

const paid = () => credits.map((entry) => [entry.submissionId, entry.amount]);

beforeEach(() => {
  zineUrl = zineBy("maker");
  bonusOn = true;
  credits.length = 0;
  warnings.length = 0;
  const row = {
    projectId: "p1",
    title: "Fixture",
    status: "SUBMITTED",
    creditsAwarded: null,
    hackatimeWaived: true,
    hackatimeHours: 6,
    ariSubmissionId: "ari-1",
  };
  rows = new Map([
    ["s1", { ...row, id: "s1", userId: "maker" }],
    ["s2", { ...row, id: "s2", userId: "mate" }],
  ]);
});

describe("the zine bonus on an approval webhook", () => {
  for (const [name, url, ticked, on, amount] of [
    ["a tick and the owner's upload", zineBy("maker"), true, true, 55],
    ["a tick and a teammate's upload", zineBy("mate"), true, true, 55],
    ["a tick without a zine", null, true, true, 50],
    ["a zine without a tick", zineBy("maker"), false, true, 50],
    ["the bonus switched off", zineBy("maker"), true, false, 50],
    ["a former member's upload", zineBy("former"), true, true, 50],
    ["a stranger's upload", zineBy("stranger"), true, true, 50],
    ["a link from somewhere else", "https://example.test/z.webp", true, true, 50],
  ] as const) {
    test(`${name} pays ${amount} for 5h`, async () => {
      zineUrl = url;
      bonusOn = on;
      await approve("s1", 5, ticked);
      expect(paid()).toEqual([["s1", amount]]);
      expect(rows.get("s1")!.zineBonus).toBe(amount === 55);
    });
  }

  for (const [name, url, ticked, on, says] of [
    ["a zine without a tick", zineBy("maker"), false, true, true],
    ["a zine with a tick", zineBy("maker"), true, true, false],
    ["no zine", null, false, true, false],
    ["the bonus switched off", zineBy("maker"), false, false, false],
  ] as const) {
    test(`${name} ${says ? "says" : "does not say"} the zine was not marked`, async () => {
      zineUrl = url;
      bonusOn = on;
      const audit = await approve("s1", 5, ticked);
      expect(audit!.description!.includes(unmarkedZineNote)).toBe(says);
      expect(warnings.some((entry) => entry.submissionId === "s1")).toBe(says);
    });
  }

  test("a team ship pays each member once, on their own hours, replays included", async () => {
    await approve("s1", 5);
    await approve("s2", 2);
    await approve("s1", 5);
    await approve("s2", 2);
    expect(paid()).toEqual([
      ["s1", 55],
      ["s2", 22],
    ]);
  });
});
