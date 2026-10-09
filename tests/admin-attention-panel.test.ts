import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ATTENTION_ALL_CLEAR_HEADLINE,
  detectAttention,
  type AttentionPanelInput,
  type AttentionSubmission,
} from "../lib/services/admin-attention-panel";

const NOW = "2026-10-06T12:00:00.000Z";
const STALE_DAYS = 14;

function submission(over: Partial<AttentionSubmission> = {}): AttentionSubmission {
  return {
    id: "sub-1",
    projectId: "proj-1",
    status: "SUBMITTED",
    createdAt: "2026-10-05T12:00:00.000Z",
    creditsAwarded: null,
    hackatimeHours: null,
    ariApprovedHours: null,
    ariDecision: null,
    ariSendError: null,
    ariFraudVerdict: null,
    ariFraudTrustScore: null,
    ariFraudCheckedAt: null,
    unifiedAirtableRecordId: null,
    unifiedError: null,
    unifiedSentAt: null,
    unifiedClaimedAt: null,
    ...over,
  };
}

function input(over: Partial<AttentionPanelInput> = {}): AttentionPanelInput {
  return {
    checkedAt: NOW,
    superadmin: true,
    staleAfterDays: STALE_DAYS,
    submissions: [],
    unexplainedDeflationIds: [],
    approvalsWithoutHoursIds: [],
    unauthorizedAttemptsLast24h: 0,
    ledgerMismatchedUsers: 0,
    balancesWithNoMovements: 0,
    ...over,
  };
}

function idsOf(result: ReturnType<typeof detectAttention>): string[] {
  return result.findings.map((f) => f.id);
}

function finding(result: ReturnType<typeof detectAttention>, id: string) {
  const match = result.findings.find((f) => f.id === id);
  expect(match, `expected a finding for ${id}, got ${idsOf(result).join(", ") || "none"}`).toBeDefined();
  return match!;
}

const HEALTHY_ACCEPTED: AttentionSubmission = submission({
  id: "sub-ok",
  projectId: "proj-ok",
  status: "ACCEPTED",
  creditsAwarded: 200,
  hackatimeHours: 20,
  ariApprovedHours: 20,
  ariDecision: "approved",
  ariSendError: null,
  unifiedAirtableRecordId: "rec123",
  unifiedSentAt: "2026-10-05T09:00:00.000Z",
});

describe("detectAttention on healthy data", () => {
  it("says nothing needs attention rather than returning an empty array", () => {
    const result = detectAttention(input({ submissions: [HEALTHY_ACCEPTED] }));
    expect(result.findings).toEqual([]);
    expect(result.allClear).toBe(true);
    expect(result.headline).toBe(ATTENTION_ALL_CLEAR_HEADLINE);
  });

  it("carries the check time so an empty panel can say when it last ran", () => {
    expect(detectAttention(input()).checkedAt).toBe(NOW);
  });

  it("stays quiet on a fresh submission still waiting on Ari", () => {
    const result = detectAttention(input({ submissions: [submission()] }));
    expect(result.findings).toEqual([]);
  });

  it("stays quiet on an explained hours cut", () => {
    const row = submission({
      id: "sub-cut",
      status: "ACCEPTED",
      creditsAwarded: 100,
      hackatimeHours: 30,
      ariApprovedHours: 10,
      ariDecision: "approved",
      unifiedAirtableRecordId: "rec9",
      unifiedSentAt: "2026-10-05T09:00:00.000Z",
    });
    expect(detectAttention(input({ submissions: [row] })).findings).toEqual([]);
  });

  it("stays quiet on a small deflation the reviewer explained", () => {
    const row = submission({
      id: "sub-small-cut",
      status: "ACCEPTED",
      creditsAwarded: 200,
      hackatimeHours: 20.01,
      ariApprovedHours: 20,
      ariDecision: "approved",
      unifiedAirtableRecordId: "rec9",
      unifiedSentAt: "2026-10-05T09:00:00.000Z",
    });
    expect(detectAttention(input({ submissions: [row] })).findings).toEqual([]);
  });

  it("stays quiet on a zero-hour approval that was deliberate", () => {
    const row = submission({
      id: "sub-zero-decision",
      status: "ACCEPTED",
      creditsAwarded: 0,
      hackatimeHours: 0,
      ariApprovedHours: 0,
      ariDecision: "approved",
      unifiedAirtableRecordId: "rec9",
      unifiedSentAt: "2026-10-05T09:00:00.000Z",
    });
    expect(detectAttention(input({ submissions: [row] })).findings).toEqual([]);
  });

  it("stays quiet on a submission well inside the stale window", () => {
    const row = submission({ id: "sub-young", createdAt: "2026-10-01T12:00:00.000Z" });
    expect(detectAttention(input({ submissions: [row] })).findings).toEqual([]);
  });

  it("stays quiet on a reconciled ledger", () => {
    expect(
      detectAttention(
        input({ ledgerMismatchedUsers: 0, balancesWithNoMovements: 0 }),
      ).findings,
    ).toEqual([]);
  });
});

describe("an approval that awarded zero credits", () => {
  const overCeiling = submission({
    id: "sub-ceiling",
    projectId: "proj-ceiling",
    status: "ACCEPTED",
    creditsAwarded: 0,
    hackatimeHours: 5000,
    ariApprovedHours: 5000,
    ariDecision: "approved",
    unifiedAirtableRecordId: "rec1",
    unifiedSentAt: "2026-10-05T09:00:00.000Z",
  });

  it("fires on an accepted approval that paid nothing above the ceiling", () => {
    const f = finding(detectAttention(input({ submissions: [overCeiling] })), "zero-credit-award");
    expect(f.count).toBe(1);
    expect(f.severity).toBe("urgent");
    expect(f.detail).toContain("2,000h ceiling");
  });

  it("says why, naming the ceiling rather than leaving a bare zero", () => {
    const f = finding(detectAttention(input({ submissions: [overCeiling] })), "zero-credit-award");
    expect(f.detail).toMatch(/deliberate decision/);
  });

  it("counts each zero award separately", () => {
    const second = { ...overCeiling, id: "sub-ceiling-2", projectId: "proj-2" };
    const f = finding(
      detectAttention(input({ submissions: [overCeiling, second] })),
      "zero-credit-award",
    );
    expect(f.count).toBe(2);
  });

  it("links straight at the project when there is only one", () => {
    const f = finding(detectAttention(input({ submissions: [overCeiling] })), "zero-credit-award");
    expect(f.href).toBe("/admin/projects/proj-ceiling");
  });

  it("links at the list when there are several", () => {
    const second = { ...overCeiling, id: "sub-ceiling-2", projectId: "proj-2" };
    const f = finding(
      detectAttention(input({ submissions: [overCeiling, second] })),
      "zero-credit-award",
    );
    expect(f.href).toBe("/admin/projects");
  });

  it("names an approval that came back with no hours figure at all", () => {
    const noFigure = submission({
      id: "sub-nofig",
      status: "ACCEPTED",
      creditsAwarded: 0,
      hackatimeHours: 0,
      ariApprovedHours: null,
      ariDecision: "approved",
      unifiedAirtableRecordId: "rec2",
      unifiedSentAt: "2026-10-05T09:00:00.000Z",
    });
    const f = finding(detectAttention(input({ submissions: [noFigure] })), "zero-credit-award");
    expect(f.detail).toMatch(/no hours figure/);
  });

  it("does not fire on an unsettled submission, because nothing was decided", () => {
    const pending = submission({ id: "sub-pending", creditsAwarded: null });
    expect(idsOf(detectAttention(input({ submissions: [pending] })))).not.toContain(
      "zero-credit-award",
    );
  });
});

describe("a Unified handoff that did not land", () => {
  const approved: Partial<AttentionSubmission> = {
    status: "ACCEPTED",
    creditsAwarded: 200,
    hackatimeHours: 20,
    ariApprovedHours: 20,
    ariDecision: "approved",
  };

  it("fires when an approved submission has no push time", () => {
    const row = submission({ id: "sub-nopush", ...approved });
    const f = finding(detectAttention(input({ submissions: [row] })), "unified-handoff-incomplete");
    expect(f.count).toBe(1);
    expect(f.detail).toContain("never attempted");
  });

  it("fires and names the recorded error", () => {
    const row = submission({ id: "sub-err", ...approved, unifiedError: "Airtable 503" });
    const f = finding(detectAttention(input({ submissions: [row] })), "unified-handoff-incomplete");
    expect(f.detail).toContain("push error");
  });

  it("fires and names a held claim, which is the case a retry cannot fix", () => {
    const row = submission({
      id: "sub-claim",
      ...approved,
      unifiedClaimedAt: "2026-10-05T09:00:00.000Z",
    });
    const f = finding(detectAttention(input({ submissions: [row] })), "unified-handoff-incomplete");
    expect(f.detail).toContain("retry refuses until the claim is cleared");
  });

  it("does not fire on an approval that reached Unified", () => {
    expect(idsOf(detectAttention(input({ submissions: [HEALTHY_ACCEPTED] })))).not.toContain(
      "unified-handoff-incomplete",
    );
  });

  it("does not fire on a submission that was never approved, because not reaching Unified is normal", () => {
    const row = submission({ id: "sub-draft", status: "DRAFT" });
    expect(idsOf(detectAttention(input({ submissions: [row] })))).not.toContain(
      "unified-handoff-incomplete",
    );
  });

  it("does not fire on a rejection, which is never forwarded", () => {
    const row = submission({ id: "sub-rej", status: "REJECTED", ariDecision: "rejected" });
    expect(idsOf(detectAttention(input({ submissions: [row] })))).not.toContain(
      "unified-handoff-incomplete",
    );
  });
});

describe("an unexplained hours cut", () => {
  const cut: AttentionSubmission = submission({
    id: "sub-cut",
    projectId: "proj-cut",
    status: "ACCEPTED",
    creditsAwarded: 130,
    hackatimeHours: 35,
    ariApprovedHours: 13,
    ariDecision: "approved",
    unifiedAirtableRecordId: "rec1",
    unifiedSentAt: "2026-10-05T09:00:00.000Z",
  });

  it("fires when the webhook recorded no reason for the cut", () => {
    const f = finding(
      detectAttention(input({ submissions: [cut], unexplainedDeflationIds: ["sub-cut"] })),
      "unexplained-deflation",
    );
    expect(f.count).toBe(1);
    expect(f.severity).toBe("urgent");
    expect(f.detail).toContain("gave no reason for the cut");
  });

  it("stays quiet on the same cut when the reviewer gave a reason", () => {
    expect(detectAttention(input({ submissions: [cut] })).findings).toEqual([]);
  });

  it("stays quiet when the flag is on a submission that no longer shows a cut", () => {
    const healed = { ...cut, hackatimeHours: 13 };
    expect(
      detectAttention(input({ submissions: [healed], unexplainedDeflationIds: ["sub-cut"] }))
        .findings,
    ).toEqual([]);
  });
});

describe("a failed Ari forward", () => {
  it("fires on a recorded send failure", () => {
    const row = submission({ id: "sub-ari", ariSendError: "Link your Slack account first" });
    const f = finding(detectAttention(input({ submissions: [row] })), "ari-send-failure");
    expect(f.count).toBe(1);
    expect(f.severity).toBe("watch");
  });

  it("stays quiet when there is no recorded failure", () => {
    expect(idsOf(detectAttention(input({ submissions: [submission()] })))).not.toContain(
      "ari-send-failure",
    );
  });
});

describe("a failed Ari fraud check", () => {
  const failed = (over: Partial<AttentionSubmission> = {}) =>
    submission({
      id: "sub-fraud",
      ariFraudVerdict: "failed",
      ariFraudTrustScore: 0.2,
      ariFraudCheckedAt: NOW,
      ...over,
    });

  it("is urgent, because credits are involved and nobody has decided", () => {
    const f = finding(
      detectAttention(input({ submissions: [failed({ creditsAwarded: 40 })] })),
      "ari-fraud-failed",
    );
    expect(f.count).toBe(1);
    expect(f.severity).toBe("urgent");
  });

  it("fires on a verdict of failed whether or not credits were paid", () => {
    expect(idsOf(detectAttention(input({ submissions: [failed()] })))).toContain(
      "ari-fraud-failed",
    );
    expect(
      idsOf(
        detectAttention(
          input({ submissions: [failed({ status: "ACCEPTED", creditsAwarded: 40 })] }),
        ),
      ),
    ).toContain("ari-fraud-failed");
  });

  it("says which of the two situations each one is in", () => {
    const result = detectAttention(
      input({
        submissions: [
          failed({ id: "paid", status: "ACCEPTED", creditsAwarded: 40, ariFraudTrustScore: 0.1 }),
          failed({ id: "unpaid", ariFraudTrustScore: 0.4 }),
        ],
      }),
    );
    const detail = finding(result, "ari-fraud-failed").detail;
    expect(detail).toContain("1 has already paid credits");
    expect(detail).toContain("1 has not been paid yet");
  });

  it("flags a verdict Ari gave no trust score behind", () => {
    const detail = finding(
      detectAttention(input({ submissions: [failed({ ariFraudTrustScore: null })] })),
      "ari-fraud-failed",
    ).detail;
    expect(detail).toContain("1 carries no trust score");
  });

  it("treats a null trust score as missing rather than as zero", () => {
    const f = finding(
      detectAttention(input({ submissions: [failed({ ariFraudTrustScore: null })] })),
      "ari-fraud-failed",
    );
    expect(f.count).toBe(1);
  });

  it("stays quiet on a passed verdict, which is not a finding", () => {
    expect(
      idsOf(
        detectAttention(input({ submissions: [failed({ ariFraudVerdict: "passed" })] })),
      ),
    ).not.toContain("ari-fraud-failed");
  });

  it("stays quiet on a submission Ari never ran a check on", () => {
    expect(idsOf(detectAttention(input({ submissions: [submission()] })))).not.toContain(
      "ari-fraud-failed",
    );
  });

  it("counts each submission once, not once per check", () => {
    const f = finding(
      detectAttention(input({ submissions: [failed(), failed({ id: "other" })] })),
      "ari-fraud-failed",
    );
    expect(f.count).toBe(2);
  });

  it("links to the one project when there is only one", () => {
    const f = finding(
      detectAttention(input({ submissions: [failed({ projectId: "proj-x" })] })),
      "ari-fraud-failed",
    );
    expect(f.href).toBe("/admin/projects/proj-x");
  });

  it("never puts the trust score or a justification in the output", () => {
    const result = detectAttention(
      input({ submissions: [failed({ ariFraudTrustScore: 0.2 })] }),
    );
    expect(JSON.stringify(result)).not.toContain("justification");
  });
});

describe("a submission waiting too long", () => {
  const old = "2026-09-01T12:00:00.000Z";

  it("fires past the stale window and names the oldest age", () => {
    const f = finding(detectAttention(input({ submissions: [submission({ createdAt: old })] })), "stale-submission");
    expect(f.count).toBe(1);
    expect(f.detail).toContain("35 days");
  });

  it("counts every stale submission", () => {
    const rows = [
      submission({ id: "a", createdAt: old }),
      submission({ id: "b", createdAt: "2026-09-20T12:00:00.000Z" }),
    ];
    expect(finding(detectAttention(input({ submissions: rows })), "stale-submission").count).toBe(2);
  });

  it("stays quiet on a settled submission, however old", () => {
    const rows = [{ ...HEALTHY_ACCEPTED, createdAt: old }];
    expect(idsOf(detectAttention(input({ submissions: rows })))).not.toContain("stale-submission");
  });
});

describe("the credit ledger", () => {
  it("fires when a balance disagrees with its own movements", () => {
    const f = finding(detectAttention(input({ ledgerMismatchedUsers: 3 })), "ledger-drift");
    expect(f.count).toBe(3);
    expect(f.severity).toBe("urgent");
  });

  it("counts a stranded balance, and says it has no movements at all", () => {
    const f = finding(detectAttention(input({ balancesWithNoMovements: 1 })), "ledger-drift");
    expect(f.count).toBe(1);
    expect(f.detail).toContain("no movements behind it");
  });

  it("adds both kinds of drift into one count", () => {
    const f = finding(
      detectAttention(input({ ledgerMismatchedUsers: 2, balancesWithNoMovements: 1 })),
      "ledger-drift",
    );
    expect(f.count).toBe(3);
  });
});

describe("an approval with no hours figure", () => {
  it("fires for a superadmin on a submission still unsettled", () => {
    const row = submission({ id: "sub-nofig", projectId: "proj-nofig" });
    const f = finding(
      detectAttention(input({ submissions: [row], approvalsWithoutHoursIds: ["sub-nofig"] })),
      "approval-without-hours",
    );
    expect(f.count).toBe(1);
    expect(f.detail).toContain("#hq-ari");
  });

  it("is not shown to an admin at all, because the audit log is superadmin-only", () => {
    const row = submission({ id: "sub-nofig" });
    const result = detectAttention(
      input({ superadmin: false, submissions: [row], approvalsWithoutHoursIds: ["sub-nofig"] }),
    );
    expect(idsOf(result)).not.toContain("approval-without-hours");
  });

  it("drops the finding once the submission has been settled some other way", () => {
    const settled = submission({ id: "sub-nofig", status: "ACCEPTED", creditsAwarded: 100 });
    const result = detectAttention(
      input({ submissions: [settled], approvalsWithoutHoursIds: ["sub-nofig"] }),
    );
    expect(idsOf(result)).not.toContain("approval-without-hours");
  });
});

describe("blocked access attempts", () => {
  it("fires for a superadmin when there were some in the last day", () => {
    const f = finding(detectAttention(input({ unauthorizedAttemptsLast24h: 4 })), "unauthorized-attempts");
    expect(f.count).toBe(4);
    expect(f.href).toBe("/admin/activity");
  });

  it("is withheld from an admin", () => {
    const result = detectAttention(input({ superadmin: false, unauthorizedAttemptsLast24h: 4 }));
    expect(idsOf(result)).not.toContain("unauthorized-attempts");
  });

  it("stays quiet at zero", () => {
    expect(detectAttention(input({ unauthorizedAttemptsLast24h: 0 })).findings).toEqual([]);
  });
});

describe("PII never reaches the output", () => {
  it("drops an email and a legal name that ride in on the input row", () => {
    const leaky = {
      ...HEALTHY_ACCEPTED,
      title: "Weather radar",
      user: { name: "Robin Banks", email: "robin@example.test" },
      recipientEmail: "robin@example.test",
    } as unknown as AttentionSubmission;

    const result = detectAttention(
      input({ submissions: [leaky], unexplainedDeflationIds: [leaky.id] }),
    );
    const serialised = JSON.stringify(result);
    expect(serialised).not.toContain("robin@example.test");
    expect(serialised).not.toContain("Robin Banks");
    expect(serialised).not.toContain("recipientEmail");
  });

  it("never emits a key the schema of the finding does not declare", () => {
    const result = detectAttention(
      input({
        submissions: [HEALTHY_ACCEPTED],
        ledgerMismatchedUsers: 1,
        unauthorizedAttemptsLast24h: 2,
      }),
    );
    for (const item of result.findings) {
      expect(Object.keys(item).sort()).toEqual([
        "count",
        "detail",
        "href",
        "id",
        "label",
        "linkLabel",
        "severity",
      ]);
    }
  });

  it("carries no free text from the input into the finding at all", () => {
    const leaky = {
      ...HEALTHY_ACCEPTED,
      title: "Weather radar",
    } as unknown as AttentionSubmission;
    const serialised = JSON.stringify(
      detectAttention(input({ submissions: [leaky], ledgerMismatchedUsers: 1 })),
    );
    expect(serialised).not.toContain("Weather radar");
  });

  it("selects no PII column in the query that feeds it, so a widened select is caught here", () => {
    const source = readFileSync(
      join(import.meta.dir, "..", "lib", "services", "admin-attention-panel.query.ts"),
      "utf8",
    );
    const select = source.slice(
      source.indexOf("SUBMISSION_SELECT"),
      source.indexOf("} as const;"),
    );
    for (const column of [
      "name",
      "email",
      "displayName",
      "firstName",
      "lastName",
      "birthdate",
      "addressLine1",
      "recipientName",
      "recipientEmail",
      "title",
      "description",
      "reviewReason",
    ]) {
      expect(
        new RegExp(`\\b${column}\\b`).test(select),
        `the query selects ${column}, which the panel has no business reading`,
      ).toBe(false);
    }
  });

  it("reads no maker relation at all, since every column it needs is on Submission", () => {
    const source = readFileSync(
      join(import.meta.dir, "..", "lib", "services", "admin-attention-panel.query.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/\buser:\s*\{\s*select/);
    expect(source).not.toMatch(/\binclude:\s*\{\s*user\b/);
  });

  it("does not put role=alert on the panel, because most of it is informational", () => {
    const source = readFileSync(
      join(import.meta.dir, "..", "app", "(admin)", "admin", "AttentionPanel.tsx"),
      "utf8",
    );
    expect(source).not.toContain('role="alert"');
    expect(source).not.toContain("aria-live");
  });

  it("gives the finding list an explicit role=list so the bullets are not decoration", () => {
    const source = readFileSync(
      join(import.meta.dir, "..", "app", "(admin)", "admin", "AttentionPanel.tsx"),
      "utf8",
    );
    expect(source).toContain('role="list"');
  });

  it("never queries a user by anything but a balance, never by identity", () => {
    const source = readFileSync(
      join(import.meta.dir, "..", "lib", "services", "admin-attention-panel.query.ts"),
      "utf8",
    );
    for (const match of source.matchAll(/select:\s*\{([^}]*)\}/g)) {
      expect(match[1]).not.toMatch(/\bemail\b/);
      expect(match[1]).not.toMatch(/\bdisplayName\b/);
    }
  });
});

describe("the summary line", () => {
  it("counts the urgent findings when there are some", () => {
    const result = detectAttention(
      input({ submissions: [HEALTHY_ACCEPTED], ledgerMismatchedUsers: 1 }),
    );
    expect(result.allClear).toBe(false);
    expect(result.headline).toBe("1 of 1 finding needs someone now.");
  });

  it("says nothing is urgent when only watch items fired", () => {
    const result = detectAttention(input({ submissions: [submission({ ariSendError: "boom" })] }));
    expect(result.headline).toContain("nothing urgent");
  });

  it("orders findings by cost, with the money first", () => {
    const result = detectAttention(
      input({
        submissions: [
          submission({ id: "stale", createdAt: "2026-09-01T12:00:00.000Z" }),
          { ...HEALTHY_ACCEPTED, id: "zero", creditsAwarded: 0, ariApprovedHours: 9000 },
        ],
        ledgerMismatchedUsers: 1,
      }),
    );
    expect(idsOf(result)).toEqual([
      "zero-credit-award",
      "ledger-drift",
      "stale-submission",
    ]);
  });

  it("survives an unparseable check time without throwing", () => {
    const result = detectAttention(input({ checkedAt: "not-a-date" }));
    expect(result.allClear).toBe(true);
  });

  it("survives an unparseable createdAt rather than calling it stale", () => {
    const row = submission({ id: "sub-bad-date", createdAt: "nonsense" });
    expect(detectAttention(input({ submissions: [row] })).findings).toEqual([]);
  });
});