import { afterEach, describe, expect, it } from "bun:test";
import { hcbOrgSlug, parseHcbTransaction } from "./hcb";

describe("parseHcbTransaction", () => {
  it("maps the v3 payload", () => {
    const parsed = parseHcbTransaction(
      {
        id: "txn_abc",
        amount_cents: -500,
        memo: " Grant to Andika ",
        date: "2026-11-03",
        type: "card_grant",
        pending: false,
        receipts: { missing: true },
      },
      "ysws-embassy",
    );
    expect(parsed).toEqual({
      id: "txn_abc",
      amountCents: -500,
      memo: "Grant to Andika",
      date: "2026-11-03",
      type: "card_grant",
      pending: false,
      receiptMissing: true,
      url: "https://hcb.hackclub.com/ysws-embassy/transactions/txn_abc",
    });
  });

  it("drops rows without an id, amount or valid date", () => {
    expect(parseHcbTransaction({ amount_cents: 1, date: "2026-11-03" }, "org")).toBeNull();
    expect(parseHcbTransaction({ id: "txn", date: "2026-11-03" }, "org")).toBeNull();
    expect(parseHcbTransaction({ id: "txn", amount_cents: 1, date: "nov 3" }, "org")).toBeNull();
  });

  it("fills a blank memo", () => {
    expect(parseHcbTransaction({ id: "txn", amount_cents: 1, date: "2026-11-03", memo: "" }, "org")?.memo).toBe("(no memo)");
  });
});

describe("hcbOrgSlug", () => {
  const original = process.env.HCB_ORG_SLUG;
  afterEach(() => {
    process.env.HCB_ORG_SLUG = original;
  });

  it("is off when blank", () => {
    process.env.HCB_ORG_SLUG = "";
    expect(hcbOrgSlug()).toBeNull();
  });

  it("rejects anything that could escape the url path", () => {
    process.env.HCB_ORG_SLUG = "../admin";
    expect(hcbOrgSlug()).toBeNull();
    process.env.HCB_ORG_SLUG = "ysws-embassy";
    expect(hcbOrgSlug()).toBe("ysws-embassy");
  });
});
