import { describe, expect, test } from "bun:test";

import { approvedHoursFrom } from "./ari-review-fields";
import { CREDITS_PER_HOUR, zineCreditsPerHour } from "./constants";
import { creditsForHours } from "./helpers";

const rates = [
  { hasZine: false, rate: CREDITS_PER_HOUR },
  { hasZine: true, rate: zineCreditsPerHour }
];

function exactCredits(netSeconds: number, rate: number): number {
  return netSeconds <= 0 ? 0 : Math.floor((netSeconds * rate) / 3600);
}

describe("approved hours stay exact across program subtraction", () => {
  for (const { hasZine, rate } of rates) {
    test(`minutes path pays the exact integer credits (hasZine ${hasZine})`, () => {
      const mismatches: string[] = [];
      for (let approved = 60; approved <= 1200; approved++) {
        for (let program = 1; program <= 60; program++) {
          const hours = approvedHoursFrom({
            approved_minutes: approved,
            minutes_breakdown: { program }
          });
          const paid = creditsForHours(hours ?? null, { hasZine });
          const expected = exactCredits((approved - program) * 60, rate);
          if (paid !== expected) mismatches.push(`${approved}-${program}: ${paid} vs ${expected}`);
        }
      }
      expect(mismatches).toEqual([]);
    });

    test(`seconds path pays the exact integer credits (hasZine ${hasZine})`, () => {
      const mismatches: string[] = [];
      for (let approved = 60; approved <= 1200; approved++) {
        for (let program = 1; program <= 60; program++) {
          const hours = approvedHoursFrom({
            approved_seconds: approved * 60,
            seconds_breakdown: { program: program * 60 }
          });
          const paid = creditsForHours(hours ?? null, { hasZine });
          const expected = exactCredits((approved - program) * 60, rate);
          if (paid !== expected) mismatches.push(`${approved}-${program}: ${paid} vs ${expected}`);
        }
      }
      expect(mismatches).toEqual([]);
    });
  }

  test("60 minutes minus 48 program minutes is 2 credits", () => {
    const hours = approvedHoursFrom({ approved_minutes: 60, minutes_breakdown: { program: 48 } });
    expect(creditsForHours(hours ?? null)).toBe(2);
  });

  test("61 minutes minus 1 program minute is 10 credits", () => {
    const hours = approvedHoursFrom({ approved_minutes: 61, minutes_breakdown: { program: 1 } });
    expect(creditsForHours(hours ?? null)).toBe(10);
  });

  test("payable program hours are subtracted in integer seconds", () => {
    const hours = approvedHoursFrom(
      { approved_minutes: 120, minutes_breakdown: { program: 60 } },
      { payableProgramHours: 0.2 }
    );
    expect(creditsForHours(hours ?? null)).toBe(creditsForHours(1.2));
  });

  test("never goes below zero", () => {
    expect(approvedHoursFrom({ approved_minutes: 30, minutes_breakdown: { program: 45 } })).toBe(0);
  });
});
