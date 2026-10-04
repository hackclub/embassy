import { describe, expect, it } from "bun:test";
import {
  ariSendAttention,
  formatAriSendError,
  reviewReasonSchema,
  unifiedAttention,
} from "./admin-attention";

describe("reviewReasonSchema", () => {
  // R10 is the reason this rule exists: a rejection the maker cannot act on is
  // the most-cited YSWS failure, and `reviewReason` is what the maker reads.
  it("refuses an absent or blank reason", () => {
    expect(reviewReasonSchema.safeParse(undefined).success).toBe(false);
    expect(reviewReasonSchema.safeParse("").success).toBe(false);
    expect(reviewReasonSchema.safeParse("      ").success).toBe(false);
  });

  it("refuses a reason too short to act on", () => {
    expect(reviewReasonSchema.safeParse("no").success).toBe(false);
    expect(reviewReasonSchema.safeParse("bad project").success).toBe(true);
  });

  it("trims, so surrounding whitespace cannot pad a thin reason", () => {
    const parsed = reviewReasonSchema.safeParse("   bad project   ");
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toBe("bad project");

    // 8 real characters plus padding must not reach the 10-character floor.
    expect(reviewReasonSchema.safeParse("      nope     ").success).toBe(false);
  });

  it("bounds the length so it stays a reason, not an essay", () => {
    expect(reviewReasonSchema.safeParse("a".repeat(500)).success).toBe(true);
    expect(reviewReasonSchema.safeParse("a".repeat(501)).success).toBe(false);
  });
});

describe("formatAriSendError", () => {
  it("treats blank as no error at all", () => {
    expect(formatAriSendError(null)).toBeNull();
    expect(formatAriSendError(undefined)).toBeNull();
    expect(formatAriSendError("   ")).toBeNull();
  });

  it("passes a real reason through", () => {
    expect(formatAriSendError("Link your Slack account")).toBe(
      "Link your Slack account",
    );
  });
});

describe("ariSendAttention", () => {
  it("is an error when Ari recorded a failure", () => {
    const attention = ariSendAttention("Ari is not configured.");
    expect(attention?.tone).toBe("error");
    expect(attention?.detail).toBe("Ari is not configured.");
  });

  it("is absent, not a warning, when nothing failed", () => {
    // A submission that has simply never been submitted is not a fault.
    expect(ariSendAttention(null)).toBeNull();
    expect(ariSendAttention("  ")).toBeNull();
  });
});

describe("unifiedAttention", () => {
  const base = {
    unifiedAirtableRecordId: null,
    unifiedSentAt: null,
    unifiedError: null,
  };

  it("never dresses an absent Unified record as a problem", () => {
    // Most submissions are not meant to reach Unified. Presenting that as a
    // warning would train admins to ignore the panel.
    const attention = unifiedAttention(base);
    expect(attention.tone).toBe("neutral");
    expect(attention.label).toBe("Not in Unified");
  });

  it("surfaces the record id and push time once it is there", () => {
    const attention = unifiedAttention({
      unifiedAirtableRecordId: "rec123",
      unifiedSentAt: "2026-10-04T12:00:00.000Z",
      unifiedError: null,
    });
    expect(attention.tone).toBe("neutral");
    expect(attention.label).toBe("In Unified");
    expect(attention.detail).toContain("rec123");
  });

  it("reports the record id even when the push time is missing", () => {
    const attention = unifiedAttention({
      unifiedAirtableRecordId: "rec123",
      unifiedSentAt: null,
      unifiedError: null,
    });
    expect(attention.detail).toBe("Record rec123");
  });

  it("treats unifiedError as the only error signal, above the record id", () => {
    // A record id plus a live error is the half-finished state; the error is
    // what the admin has to act on.
    const attention = unifiedAttention({
      unifiedAirtableRecordId: "rec123",
      unifiedSentAt: null,
      unifiedError: "Airtable 503",
    });
    expect(attention.tone).toBe("error");
    expect(attention.label).toBe("Unified push failed");
    expect(attention.detail).toBe("Airtable 503");
  });

  it("survives an unparseable push timestamp", () => {
    const attention = unifiedAttention({
      unifiedAirtableRecordId: "rec123",
      unifiedSentAt: "not-a-date",
      unifiedError: null,
    });
    expect(attention.tone).toBe("neutral");
    expect(attention.detail).toBe("Record rec123");
  });
});
