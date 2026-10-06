import { describe, expect, it } from "bun:test";

// The rule the epoch enforces, expressed without Redis so it is testable: a token is
// dead once the epoch has moved past the moment it was issued.
function isSuperseded(iat: number | undefined, epoch: number): boolean {
  if (typeof iat !== "number" || !Number.isFinite(iat)) return false;
  return iat < epoch;
}

describe("a session epoch signs out tokens issued before it", () => {
  it("kills every token issued before the bump", () => {
    const epoch = 1_800_000_000;
    expect(isSuperseded(1_799_999_999, epoch)).toBe(true);
    expect(isSuperseded(epoch - 1, epoch)).toBe(true);
  });

  it("keeps every token issued at or after the bump", () => {
    const epoch = 1_800_000_000;
    expect(isSuperseded(epoch, epoch)).toBe(false);
    expect(isSuperseded(epoch + 1, epoch)).toBe(false);
  });

  it("kills nothing before the first bump, because the epoch starts at zero", () => {
    expect(isSuperseded(1_600_000_000, 0)).toBe(false);
  });

  // Fail open rather than locking everybody out if iat is ever missing or mangled.
  it("does not lock anyone out when the issue time is unusable", () => {
    expect(isSuperseded(undefined, 1_800_000_000)).toBe(false);
    expect(isSuperseded(Number.NaN, 1_800_000_000)).toBe(false);
  });
});