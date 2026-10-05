import { describe, expect, test } from "bun:test";

import { approvedHoursFrom } from "../app/api/webhooks/ari/route";

/**
 * Ari moved its internal time handling to seconds, announced 2026-10-04
 * (ts 1791082140.837589) and live from 2026-10-05 14:00 EDT.
 *
 * The legacy fields survived and still mean what they say, which is the part worth
 * writing down because the announcement did not say it. Verified against
 * `hackclub/ari` on `main`, and in its own contract test
 * `src/lib/server/outboundVersion3.test.ts`, which pins 7288 seconds to
 * `approved_minutes: 121` and `approved_hours: 2`:
 *
 *   - `approved_seconds`  exact integer seconds. New, and the field Ari's docs say
 *                         new integrations should read.
 *   - `approved_minutes`  still whole minutes.
 *   - `approved_hours`    still hours, rounded to one decimal.
 *
 * So the unit was never in doubt for the legacy fields. It was a real risk while it
 * was unknown, and these tests exist so nobody reintroduces a ceiling that silently
 * underpays: the interim guard refused anything over 24 hours, and Ari's own docs
 * example is `approved_hours: 33`, so that guard would have swallowed legitimate
 * awards with no log line.
 */
describe("approvedHoursFrom", () => {
  test("prefers exact seconds, which is the field Ari says to read", () => {
    expect(approvedHoursFrom({ approved_seconds: 7288 })).toBeCloseTo(2.0244, 4);
  });

  test("seconds win over both legacy fields when all three are present", () => {
    // Ari derives the legacy pair from seconds, so they agree. Reading seconds
    // first means the unit is never a question and the figure is exact.
    expect(
      approvedHoursFrom({ approved_seconds: 3600, approved_minutes: 60, approved_hours: 1 }),
    ).toBe(1);
  });

  test("converts minutes when seconds are absent", () => {
    expect(approvedHoursFrom({ approved_minutes: 90 })).toBe(1.5);
  });

  test("falls back to hours last", () => {
    expect(approvedHoursFrom({ approved_hours: 10 })).toBe(10);
  });

  test("prefers minutes over hours, which are the lossy pair", () => {
    expect(approvedHoursFrom({ approved_minutes: 121, approved_hours: 2 })).toBeCloseTo(
      2.0167,
      4,
    );
  });

  test("returns undefined when Ari sent no figure at all", () => {
    expect(approvedHoursFrom({})).toBeUndefined();
    expect(approvedHoursFrom({ approved_seconds: null, approved_minutes: null })).toBeUndefined();
  });

  test("does not treat an explicit zero as a figure", () => {
    // A nullish coalesce would happily read 0 here and pay nothing while looking
    // like a successful award.
    expect(approvedHoursFrom({ approved_seconds: 0, approved_minutes: 90 })).toBe(0);
    expect(approvedHoursFrom({ approved_hours: 0 })).toBe(0);
  });

  test("carries a large legitimate award through", () => {
    // Ari's own documentation example is 33 hours. An interim guard set at 24
    // would have refused this and paid nothing, silently.
    expect(approvedHoursFrom({ approved_hours: 33 })).toBe(33);
    expect(approvedHoursFrom({ approved_seconds: 33 * 3600 })).toBe(33);
  });

  test("does not itself cap: that is creditsForHours' job, and it logs", () => {
    // The credit ceiling lives in one place and writes a warning when it trips.
    // Duplicating it here is what caused the silent zero.
    expect(approvedHoursFrom({ approved_seconds: 3600 * 5000 })).toBe(5000);
  });
});