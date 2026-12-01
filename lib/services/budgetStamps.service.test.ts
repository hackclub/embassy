import { describe, expect, it, mock } from "bun:test";

let staffEmails: string[] = [];
const realSuperadmins = await import("@/lib/superadmins");
mock.module("@/lib/superadmins", () => ({
  ...realSuperadmins,
  superadminEmailList: () => staffEmails,
}));

const { participantWhere } = await import("./budgetStamps.service");

describe("participantWhere", () => {
  it("keeps only the participant role", () => {
    staffEmails = [];
    expect(participantWhere()).toEqual({ role: "PARTICIPANT" });
  });

  it("also drops superadmins granted through SUPERADMIN_EMAILS", () => {
    staffEmails = ["boss@example.com"];
    expect(participantWhere()).toEqual({
      role: "PARTICIPANT",
      NOT: { email: { in: ["boss@example.com"], mode: "insensitive" } },
    });
  });
});
