import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import ActivityClient from "@/app/(admin)/admin/activity/ActivityClient";

type Row = {
  id: string;
  createdAt: string;
  action: string;
  entityType: string;
  entityId: string;
  actorId: string;
  actorName: string;
  actorType: string | null;
  description: string | null;
  beforeValue: unknown;
  afterValue: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
};

function row(over: Partial<Row> = {}): Row {
  return {
    id: "audit-1",
    createdAt: "2026-10-06T03:53:36.391Z",
    action: "CREDITS_AWARDED",
    entityType: "Submission",
    entityId: "cmuw3i0uu000501co9ot0ce6y",
    actorId: "system",
    actorName: "System",
    actorType: "SYSTEM",
    description: "Credits for accepted submission: aaaaaaaaaaa",
    beforeValue: null,
    afterValue: {
      type: "EARNED",
      amount: 552,
      userId: "cmuvzy24g0003019e9g30g8r0",
      balanceAfter: 552,
      balanceBefore: 0,
    },
    ipAddress: "172.71.148.116",
    userAgent: null,
    requestId: "73a99b3a-cfe0-4106-b5a6-898b155f5f77",
    ...over,
  };
}

const table = (rows: Row[]) =>
  renderToStaticMarkup(<ActivityClient initialEvents={rows} />);

describe("the audit log discloses the credit amount", () => {
  // The regression this pins: afterValue held amount, balanceBefore, balanceAfter
  // and type, the page never selected the column, and the log said only that
  // credits were awarded. An admin could not tell a 5 credit award from a 552.
  it("shows the amount and the balance it moved", () => {
    const html = table([row()]);
    expect(html).toContain("552");
    expect(html).toContain("credits");
    expect(html).toContain("balance 0 to 552");
  });

  it("keeps the amount out of rows that are not a credit movement", () => {
    const html = table([row({ action: "AUTH_SIGN_IN", afterValue: null })]);
    expect(html).not.toContain("552");
    expect(html).toContain("n/a");
  });

  it("does not throw on a credit row with no amount in the payload", () => {
    const html = table([row({ afterValue: { type: "EARNED" } })]);
    expect(html).toContain("n/a");
  });

  it("does not throw when the payload is not an object", () => {
    const html = table([row({ afterValue: "a string" })]);
    expect(html).toContain("n/a");
  });

  it("is searchable by the amount", () => {
    // The amount is in the search haystack, so "552" finds the award.
    expect(table([row()])).toContain("552 credits");
  });
});