import { describe, expect, it } from "bun:test";
import {
  fraudRecord,
  lowestTrustScore,
  sanitizedFraudChecks,
} from "./ari-review-fields";

type Check = Parameters<typeof lowestTrustScore>[0][number];

function check(over: Partial<Check> = {}): Check {
  return {
    email: "maker@example.test",
    slack_id: "U_MAKER",
    trust_score: 0.9,
    justification: null,
    ...over,
  } as Check;
}

describe("lowestTrustScore", () => {
  it("takes the minimum, because the weakest identity decides the verdict", () => {
    expect(lowestTrustScore([check({ trust_score: 0.8 }), check({ trust_score: 0.2 })])).toBe(0.2);
  });

  it("returns null when Ari reported no score at all", () => {
    expect(lowestTrustScore([check({ trust_score: null })])).toBeNull();
  });

  it("returns null for an empty check list", () => {
    expect(lowestTrustScore([])).toBeNull();
  });

  it("distinguishes a missing score from a score of zero", () => {
    expect(lowestTrustScore([check({ trust_score: null })])).not.toBe(0);
  });

  it("ignores a non-finite score rather than letting it win the minimum", () => {
    expect(
      lowestTrustScore([check({ trust_score: NaN }), check({ trust_score: 0.5 })]),
    ).toBe(0.5);
  });

  it("keeps a legitimate zero", () => {
    expect(lowestTrustScore([check({ trust_score: 0 })])).toBe(0);
  });

  it("survives a score of the wrong type", () => {
    expect(
      lowestTrustScore([check({ trust_score: "0.4" as unknown as number })]),
    ).toBeNull();
  });
});

describe("sanitizedFraudChecks", () => {
  it("never stores the maker's email, which is PII we already hold", () => {
    const stored = JSON.stringify(sanitizedFraudChecks([check()]));
    expect(stored).not.toContain("maker@example.test");
    expect(stored).not.toContain("email");
  });

  it("keeps the slack id, which is how an admin tells identities apart", () => {
    expect(sanitizedFraudChecks([check({ slack_id: "U_X" })])).toEqual([
      { slack_id: "U_X", trust_score: 0.9, justification: null },
    ]);
  });

  it("keeps a null slack id rather than dropping the check", () => {
    expect(sanitizedFraudChecks([check({ slack_id: null })])).toEqual([
      { slack_id: null, trust_score: 0.9, justification: null },
    ]);
  });

  it("truncates the justification, which is unbounded free text", () => {
    const stored = sanitizedFraudChecks([check({ justification: "x".repeat(5000) })]);
    expect(stored[0]!.justification).toHaveLength(600);
  });

  it("normalises an empty justification to null rather than an empty string", () => {
    expect(sanitizedFraudChecks([check({ justification: "   " })])[0]).toEqual({
      slack_id: "U_MAKER",
      trust_score: 0.9,
      justification: null,
    });
  });

  it("caps the number of checks, since Ari sends one per maker and collaborator", () => {
    const many = Array.from({ length: 500 }, () => check());
    expect(sanitizedFraudChecks(many)).toHaveLength(20);
  });

  it("nulls a non-finite score instead of writing it to a float column", () => {
    expect(sanitizedFraudChecks([check({ trust_score: Infinity })])[0]).toEqual({
      slack_id: "U_MAKER",
      trust_score: null,
      justification: null,
    });
  });
});

describe("fraudRecord", () => {
  it("carries the verdict through unchanged", () => {
    expect(fraudRecord({ verdict: "failed", checks: [] }).ariFraudVerdict).toBe("failed");
    expect(fraudRecord({ verdict: "passed", checks: [] }).ariFraudVerdict).toBe("passed");
  });

  it("pairs the verdict with the score that decided it", () => {
    const record = fraudRecord({
      verdict: "failed",
      checks: [check({ trust_score: 0.7 }), check({ slack_id: "U_B", trust_score: 0.1 })],
    });
    expect(record.ariFraudTrustScore).toBe(0.1);
  });

  it("records a passed verdict just as durably as a failed one", () => {
    const record = fraudRecord({ verdict: "passed", checks: [check()] });
    expect(record.ariFraudTrustScore).toBe(0.9);
    expect(record.ariFraudChecks).toHaveLength(1);
  });

  it("survives a payload with no checks at all", () => {
    expect(fraudRecord({ verdict: "failed", checks: [] })).toEqual({
      ariFraudVerdict: "failed",
      ariFraudTrustScore: null,
      ariFraudChecks: [],
    });
  });

  // parseEvent only checks that payload.event is a string, so Ari can retry a
  // malformed body forever if anything here throws.
  it("acks instead of throwing when checks is missing or not an array", () => {
    expect(
      fraudRecord({ verdict: "failed", checks: undefined }).ariFraudChecks,
    ).toEqual([]);
    expect(
      fraudRecord({ verdict: "failed", checks: "nope" as unknown as [] })
        .ariFraudChecks,
    ).toEqual([]);
    expect(
      fraudRecord({ verdict: "failed", checks: null }).ariFraudTrustScore,
    ).toBeNull();
    expect(fraudRecord({ verdict: "failed" }).ariFraudVerdict).toBe("failed");
  });
});