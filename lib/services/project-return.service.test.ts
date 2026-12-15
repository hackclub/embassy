import { describe, expect, it } from "bun:test";
import { changesRequestedData } from "@/lib/projectReturnState";
import {
  cancelReturn,
  confirmReturn,
  returnBlocker,
  returnRequestTtlMs,
  type PendingReturnRequest,
  type ReturnDeps,
  type ReturnableSubmission,
} from "./project-return.service";

const now = new Date("2026-12-15T12:00:00Z");

function submission(
  overrides: Partial<ReturnableSubmission> = {},
): ReturnableSubmission {
  return {
    id: "sub1",
    userId: "maker",
    status: "SUBMITTED",
    creditsAwarded: null,
    teamLeadSubmissionId: null,
    teammateCount: 0,
    holdsReview: true,
    ariPhase: null,
    ariDecision: null,
    ...overrides,
  };
}

function setup(
  options: {
    request?: Partial<PendingReturnRequest>;
    submission?: ReturnableSubmission | null;
    withdrawFails?: boolean;
    setChangesRequestedFails?: boolean;
    resendFails?: boolean;
  } = {},
) {
  const request: PendingReturnRequest = {
    id: "req1",
    requesterSlackId: "U1",
    requesterUserId: "maker",
    submissionId: "sub1",
    expiresAt: new Date(now.getTime() + returnRequestTtlMs),
    usedAt: null,
    ...options.request,
  };
  const state = { draft: false, withdrawn: 0, audits: 0, resent: 0, dms: 0 };
  const deps: ReturnDeps = {
    findRequest: async () => request,
    claimRequest: async () => {
      if (request.usedAt) return false;
      request.usedAt = now;
      return true;
    },
    loadSubmission: async () =>
      options.submission === undefined ? submission() : options.submission,
    withdraw: async () => {
      state.withdrawn += 1;
      if (options.withdrawFails) throw new Error("ari down");
    },
    setChangesRequested: async () => {
      if (options.setChangesRequestedFails) return false;
      state.draft = true;
      return true;
    },
    resend: async () => {
      state.resent += 1;
      return !options.resendFails;
    },
    audit: async () => {
      state.audits += 1;
    },
    notify: async () => {
      state.dms += 1;
    },
  };
  return { deps, state, request };
}

describe("returnBlocker", () => {
  it("allows a plain submitted ship", () => {
    expect(returnBlocker(submission())).toBeNull();
    expect(returnBlocker(submission({ ariPhase: "review" }))).toBeNull();
  });

  it.each(["under_review", "fraud_review", "second_pass"])(
    "refuses a ship a reviewer picked up (%s)",
    (ariPhase) => {
      expect(returnBlocker(submission({ ariPhase }))).toContain("ask staff");
    },
  );

  it("refuses a ship with a decision on it", () => {
    expect(returnBlocker(submission({ ariDecision: "changes" }))).toContain(
      "ask staff",
    );
  });

  it("puts a withdrawn ship back in review when it changed meanwhile", async () => {
    const { deps, state } = setup({ setChangesRequestedFails: true });
    const outcome = await confirmReturn(
      { requestId: "req1", clickerSlackId: "U1", now },
      deps,
    );
    expect(outcome.kind).toBe("blocked");
    expect(state.withdrawn).toBe(1);
    expect(state.resent).toBe(1);
    expect(state.audits).toBe(0);
  });

  it("says staff must resend when putting it back fails", async () => {
    const { deps } = setup({
      setChangesRequestedFails: true,
      resendFails: true,
    });
    const outcome = await confirmReturn(
      { requestId: "req1", clickerSlackId: "U1", now },
      deps,
    );
    expect(outcome).toEqual({
      kind: "blocked",
      reason: expect.stringContaining("Staff need to resend it"),
    });
  });

  it.each(["FRAUD_REVIEW", "ACCEPTED", "REJECTED"])("refuses %s", (status) => {
    expect(returnBlocker(submission({ status }))).toContain(
      "already been reviewed",
    );
  });

  it("refuses a draft with its own reason", () => {
    expect(returnBlocker(submission({ status: "DRAFT" }))).toContain(
      "isn't submitted",
    );
  });

  it("refuses a ship that awarded credits", () => {
    expect(returnBlocker(submission({ creditsAwarded: 3 }))).toContain(
      "already been reviewed",
    );
  });

  it("refuses team ships on either side", () => {
    expect(returnBlocker(submission({ teammateCount: 1 }))).toContain(
      "team review",
    );
    expect(
      returnBlocker(submission({ teamLeadSubmissionId: "lead" })),
    ).toContain("team review");
  });
});

describe("confirmReturn", () => {
  it("withdraws, drafts and audits once", async () => {
    const { deps, state } = setup();
    expect(
      await confirmReturn(
        { requestId: "req1", clickerSlackId: "U1", now },
        deps,
      ),
    ).toEqual({
      kind: "returned",
    });
    expect(state).toEqual({
      draft: true,
      withdrawn: 1,
      audits: 1,
      resent: 0,
      dms: 1,
    });
  });

  it("ignores another clicker and keeps the request usable", async () => {
    const { deps, state, request } = setup();
    expect(
      await confirmReturn(
        { requestId: "req1", clickerSlackId: "U2", now },
        deps,
      ),
    ).toEqual({
      kind: "ignored",
    });
    expect(request.usedAt).toBeNull();
    expect(state.draft).toBe(false);
  });

  it("refuses an expired request", async () => {
    const { deps, state } = setup({
      request: { expiresAt: new Date(now.getTime() - 1) },
    });
    expect(
      (
        await confirmReturn(
          { requestId: "req1", clickerSlackId: "U1", now },
          deps,
        )
      ).kind,
    ).toBe("expired");
    expect(state.draft).toBe(false);
  });

  it("refuses a used request", async () => {
    const { deps, state } = setup({ request: { usedAt: now } });
    expect(
      (
        await confirmReturn(
          { requestId: "req1", clickerSlackId: "U1", now },
          deps,
        )
      ).kind,
    ).toBe("used");
    expect(state.withdrawn).toBe(0);
  });

  it("treats a double click as one return", async () => {
    const { deps, state } = setup();
    const input = { requestId: "req1", clickerSlackId: "U1", now };
    const [first, second] = [
      await confirmReturn(input, deps),
      await confirmReturn(input, deps),
    ];
    expect(first.kind).toBe("returned");
    expect(second.kind).toBe("used");
    expect(state.withdrawn).toBe(1);
    expect(state.audits).toBe(1);
    expect(state.dms).toBe(1);
  });

  it("sends no DM when the return did not happen", async () => {
    const { deps, state } = setup({ setChangesRequestedFails: true });
    await confirmReturn({ requestId: "req1", clickerSlackId: "U1", now }, deps);
    expect(state.dms).toBe(0);
  });

  it("still returns when the DM throws", async () => {
    const { deps } = setup();
    deps.notify = async () => {
      throw new Error("slack down");
    };
    expect(
      (
        await confirmReturn(
          { requestId: "req1", clickerSlackId: "U1", now },
          deps,
        )
      ).kind,
    ).toBe("returned");
  });

  it("leaves the status alone when the withdrawal fails", async () => {
    const { deps, state } = setup({ withdrawFails: true });
    expect(
      (
        await confirmReturn(
          { requestId: "req1", clickerSlackId: "U1", now },
          deps,
        )
      ).kind,
    ).toBe("withdrawFailed");
    expect(state.draft).toBe(false);
    expect(state.audits).toBe(0);
  });

  it("refuses when the ship was decided after the request", async () => {
    const { deps, state } = setup({
      submission: submission({ status: "ACCEPTED" }),
    });
    expect(
      (
        await confirmReturn(
          { requestId: "req1", clickerSlackId: "U1", now },
          deps,
        )
      ).kind,
    ).toBe("blocked");
    expect(state.withdrawn).toBe(0);
    expect(state.draft).toBe(false);
  });

  it("refuses a ship that gained credits", async () => {
    const { deps, state } = setup({
      submission: submission({ creditsAwarded: 2 }),
    });
    expect(
      (
        await confirmReturn(
          { requestId: "req1", clickerSlackId: "U1", now },
          deps,
        )
      ).kind,
    ).toBe("blocked");
    expect(state.draft).toBe(false);
  });

  it("skips the withdrawal for a ship review never held", async () => {
    const { deps, state } = setup({
      submission: submission({ holdsReview: false }),
    });
    expect(
      (
        await confirmReturn(
          { requestId: "req1", clickerSlackId: "U1", now },
          deps,
        )
      ).kind,
    ).toBe("returned");
    expect(state.withdrawn).toBe(0);
    expect(state.draft).toBe(true);
  });
});

describe("cancelReturn", () => {
  it("cancels once and changes nothing", async () => {
    const { deps, state } = setup();
    const input = { requestId: "req1", clickerSlackId: "U1", now };
    expect((await cancelReturn(input, deps)).kind).toBe("cancelled");
    expect((await cancelReturn(input, deps)).kind).toBe("used");
    expect(state.draft).toBe(false);
  });

  it("ignores another clicker", async () => {
    const { deps } = setup();
    expect(
      (
        await cancelReturn(
          { requestId: "req1", clickerSlackId: "U2", now },
          deps,
        )
      ).kind,
    ).toBe("ignored");
  });
});

describe("changesRequestedData", () => {
  it("leaves the state a changes decision leaves", () => {
    const data = changesRequestedData(now);
    expect(data).toMatchObject({
      status: "REJECTED",
      ariDecision: "changes",
      ariPhase: "reviewed",
      reviewedAt: now,
      reviewedById: null,
      ariSubmissionId: null,
      reviewPlatform: null,
      reviewSequence: null,
    });
    expect(data.reviewReason.length).toBeGreaterThan(0);
  });
});
