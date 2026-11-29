import { describe, expect, it } from "bun:test";
import { summariseShips, type ShipRow } from "./shipStats";

let nextId = 0;

function row(overrides: Partial<ShipRow>): ShipRow {
  nextId += 1;
  return {
    id: `ship-${nextId}`,
    status: "SUBMITTED",
    projectId: null,
    ariApprovedHours: null,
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
      row({ status: "DRAFT", projectId: "a", hackatimeHours: 5 }),
      row({ status: "REJECTED", projectId: "b", hackatimeHours: 3 }),
    ]);
    expect(stats.hours).toBe(0);
    expect(stats.projects).toBe(0);
  });

  it("counts approved hours, not claimed hours", () => {
    const stats = summariseShips([
      row({
        status: "ACCEPTED",
        projectId: "a",
        ariApprovedHours: 4,
        hackatimeHours: 7,
      }),
      row({
        status: "ACCEPTED",
        projectId: "b",
        ariApprovedHours: 2.25,
        hackatimeHours: 9,
      }),
    ]);
    expect(stats.hours).toBe(6.3);
  });

  it("does not add hours for ships still in review", () => {
    const stats = summariseShips([
      row({ status: "ACCEPTED", projectId: "a", ariApprovedHours: 3 }),
      row({ status: "SUBMITTED", projectId: "b", hackatimeHours: 10 }),
      row({ status: "FRAUD_REVIEW", projectId: "c", hackatimeHours: 10 }),
    ]);
    expect(stats.hours).toBe(3);
    expect(stats.projects).toBe(3);
  });

  it("falls back to claimed hours for accepted ships without a reviewed figure", () => {
    const stats = summariseShips([
      row({ status: "ACCEPTED", projectId: "a", hackatimeHours: 1.5 }),
    ]);
    expect(stats.hours).toBe(1.5);
  });

  it("keeps a reviewed zero instead of falling back to claimed hours", () => {
    const stats = summariseShips([
      row({
        status: "ACCEPTED",
        projectId: "a",
        ariApprovedHours: 0,
        hackatimeHours: 8,
      }),
    ]);
    expect(stats.hours).toBe(0);
  });

  it("counts a resubmitted project once after a rejection", () => {
    const stats = summariseShips([
      row({ status: "REJECTED", projectId: "a", hackatimeHours: 6 }),
      row({ status: "ACCEPTED", projectId: "a", ariApprovedHours: 5 }),
    ]);
    expect(stats.hours).toBe(5);
    expect(stats.projects).toBe(1);
    expect(stats.approved).toBe(1);
  });

  it("counts the same row once even if it is loaded twice", () => {
    const accepted = row({
      status: "ACCEPTED",
      projectId: "a",
      ariApprovedHours: 4,
      creditsAwarded: 40,
    });
    const stats = summariseShips([accepted, accepted]);
    expect(stats.hours).toBe(4);
    expect(stats.approved).toBe(1);
    expect(stats.stamps).toBe(40);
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

  it("rounds only the final total", () => {
    const stats = summariseShips([
      row({ status: "ACCEPTED", ariApprovedHours: 0.04 }),
      row({ status: "ACCEPTED", ariApprovedHours: 0.04 }),
      row({ status: "ACCEPTED", ariApprovedHours: 0.04 }),
    ]);
    expect(stats.hours).toBe(0.1);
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
