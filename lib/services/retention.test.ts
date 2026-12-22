import { afterAll, describe, expect, it, mock, setSystemTime } from "bun:test";

const count = async () => 0;

mock.module("@/lib/prisma", () => ({
  prisma: {
    auditLog: { count },
    emailDelivery: { count },
    passportOrder: { count },
    pageView: { count },
  },
}));

const { previewRetentionPurge } = await import("@/lib/services/retention");

afterAll(() => {
  setSystemTime();
});

describe("retention cutoffs", () => {
  it("stops at the end of a shorter month instead of spilling into the next", async () => {
    process.env.RETENTION_AUDIT_MONTHS = "3";
    setSystemTime(new Date("2027-05-31T12:00:00Z"));
    const plan = await previewRetentionPurge();
    expect(plan.auditCutoff.toISOString()).toBe("2027-02-28T12:00:00.000Z");
  });

  it("keeps the day of the month when it exists", async () => {
    process.env.RETENTION_AUDIT_MONTHS = "3";
    setSystemTime(new Date("2027-05-15T12:00:00Z"));
    const plan = await previewRetentionPurge();
    expect(plan.auditCutoff.toISOString()).toBe("2027-02-15T12:00:00.000Z");
  });
});
