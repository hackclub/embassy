import { describe, expect, it } from "bun:test";
import {
  ariSendAttention,
  deflationAttention,
  eligibilityAttention,
  isAdminSettableStatus,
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

describe("deflationAttention", () => {
  it("returns null when there is no cut, so a normal approval costs nothing", () => {
    expect(deflationAttention({ ariApprovedHours: 20, hackatimeHours: 20, unexplained: false })).toBeNull();
    // Approved ABOVE our own figure is not a cut and must not be reported as one.
    expect(deflationAttention({ ariApprovedHours: 22, hackatimeHours: 20, unexplained: false })).toBeNull();
  });

  it("returns null when Ari sent no figure", () => {
    expect(deflationAttention({ ariApprovedHours: null, hackatimeHours: 20, unexplained: false })).toBeNull();
    expect(deflationAttention({ ariApprovedHours: 12, hackatimeHours: null, unexplained: false })).toBeNull();
  });

  // Float noise from two different sources is not a decision.
  it("ignores a difference below the epsilon", () => {
    expect(deflationAttention({ ariApprovedHours: 20.001, hackatimeHours: 20, unexplained: false })).toBeNull();
  });

  // The case #meta is full of. Error tone, because noticing it is the job.
  it("raises an unexplained cut at error tone with both figures", () => {
    const a = deflationAttention({ ariApprovedHours: 13, hackatimeHours: 35, unexplained: true });
    expect(a?.tone).toBe("error");
    expect(a?.label).toContain("no reason");
    expect(a?.detail).toContain("13h");
    expect(a?.detail).toContain("35h");
    expect(a?.detail).toContain("22h");
    // The remedy, not just the observation.
    expect(a?.detail).toContain("appeal");
  });

  // A cut with a stated reason is a review decision, not an incident.
  it("keeps an explained cut at neutral tone", () => {
    const a = deflationAttention({ ariApprovedHours: 33, hackatimeHours: 35, unexplained: false });
    expect(a?.tone).toBe("neutral");
    expect(a?.label).not.toContain("no reason");
    expect(a?.detail).toContain("stated reason");
  });

  it("shows one decimal rather than float noise", () => {
    const a = deflationAttention({ ariApprovedHours: 33.3333333, hackatimeHours: 35, unexplained: false });
    expect(a?.detail).toContain("33.3h");
    expect(a?.detail).not.toContain("33.3333333");
  });

  // A negative cut must never render as a cut of "-5h".
  it("never renders a negative cut", () => {
    const a = deflationAttention({ ariApprovedHours: 30, hackatimeHours: 25, unexplained: false });
    expect(a).toBeNull();
  });
});

describe("eligibilityAttention", () => {
  it("says nothing when the maker is eligible", () => {
    expect(eligibilityAttention(true)).toBeNull();
  });

  // Approved, credited, and nobody can be shipped anything.
  it("raises an error when HCA says the maker is not eligible", () => {
    const a = eligibilityAttention(false);
    expect(a?.tone).toBe("error");
    expect(a?.detail).toContain("Hack Club Accounts");
    // Editing our copy would not reach Unified, so say so rather than imply a fix here.
    expect(a?.detail).toContain("will not reach Unified");
  });

  // Missing data is not the same as a known ineligibility.
  it("is neutral, not an error, when HCA sent no flag", () => {
    for (const v of [null, undefined]) {
      const a = eligibilityAttention(v);
      expect(a?.tone).toBe("neutral");
      expect(a?.detail).toContain("no ysws_eligible flag");
    }
  });
});

describe("isAdminSettableStatus", () => {
  // The hole this closes: an admin override that could write ACCEPTED produced a
  // row with no Ari decision behind it, which read as approved in the admin panel
  // while blocking the real webhook path and leaving the project unsettleable.
  it("refuses ACCEPTED, which is Ari's to give", () => {
    expect(isAdminSettableStatus("ACCEPTED")).toBe(false);
  });

  it("allows every other status an admin legitimately owns", () => {
    for (const s of ["DRAFT", "SUBMITTED", "REJECTED"]) {
      expect(isAdminSettableStatus(s)).toBe(true);
    }
  });

  it("refuses anything not a known status", () => {
    for (const s of ["", "accepted", "APPROVED", "DELETED", "SUBMITTED "]) {
      expect(isAdminSettableStatus(s)).toBe(false);
    }
  });

  it("is case-sensitive, so a mangled value cannot slip through", () => {
    expect(isAdminSettableStatus("submitted")).toBe(false);
  });
});
