import { describe, expect, it } from "bun:test";
import { summariseShips, type ShipRow } from "./shipStats";

function row(overrides: Partial<ShipRow>): ShipRow {
  return {
    status: "SUBMITTED",
    projectId: null,
    ariApprovedHours: null,
    journalHours: null,
    hackatimeHours: null,
    creditsAwarded: null,
    ...overrides,
  };
}

describe("summariseShips", () => {
  it("returns zeros with no ships", () => {
    expect(summariseShips([])).toEqual({
      hours: 0,
      projects: 0,
      approved: 0,
      stamps: 0,
    });
  });

  it("ignores drafts and rejected ships", () => {
    const stats = summariseShips([
      row({ status: "DRAFT", projectId: "a", journalHours: 5 }),
      row({ status: "REJECTED", projectId: "b", journalHours: 3 }),
    ]);
    expect(stats.hours).toBe(0);
    expect(stats.projects).toBe(0);
  });

  it("prefers approved hours over journal and hackatime hours", () => {
    const stats = summariseShips([
      row({
        status: "ACCEPTED",
        projectId: "a",
        ariApprovedHours: 4,
        journalHours: 6,
        hackatimeHours: 7,
      }),
      row({ projectId: "b", journalHours: 2.25, hackatimeHours: 9 }),
      row({ projectId: "c", hackatimeHours: 1.5 }),
    ]);
    expect(stats.hours).toBe(7.8);
  });

  it("counts a project shipped twice once", () => {
    const stats = summariseShips([
      row({ status: "ACCEPTED", projectId: "a" }),
      row({ projectId: "a" }),
      row({ projectId: null }),
      row({ projectId: null }),
    ]);
    expect(stats.projects).toBe(3);
  });

  it("only counts stamps from approved ships", () => {
    const stats = summariseShips([
      row({ status: "ACCEPTED", creditsAwarded: 40 }),
      row({ status: "ACCEPTED", creditsAwarded: 22 }),
      row({ status: "FRAUD_REVIEW", creditsAwarded: 99 }),
    ]);
    expect(stats.approved).toBe(2);
    expect(stats.stamps).toBe(62);
  });
});
