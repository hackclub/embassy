import { expect, test } from "bun:test";
import { summarizeAriHitRate } from "./ariHitRate";

test("counts hits within 0.05h and sums only the hours ari reported above ours", () => {
  const summary = summarizeAriHitRate([
    { ariReportedHours: 4, ariApprovedHours: 4.02 },
    { ariReportedHours: 8.75, ariApprovedHours: 7.73 },
    { ariReportedHours: 3, ariApprovedHours: 4 },
    { ariReportedHours: null, ariApprovedHours: 5 }
  ]);
  expect(summary.compared).toBe(3);
  expect(summary.hits).toBe(1);
  expect(summary.misses).toBe(2);
  expect(summary.hitRate).toBeCloseTo(1 / 3, 5);
  expect(summary.extraHours).toBeCloseTo(1.02, 5);
});

test("has no hit rate with nothing to compare", () => {
  expect(summarizeAriHitRate([]).hitRate).toBeNull();
});
