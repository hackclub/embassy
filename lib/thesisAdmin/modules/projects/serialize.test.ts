import { expect, test } from "bun:test";
import { serializeSubmission } from "./serialize";

test("a stored unified error never carries a raw email to Thesis", () => {
  const submission = serializeSubmission({
    id: "s1",
    status: "ACCEPTED",
    ariPhase: null,
    ariDecision: null,
    ariSubmissionId: null,
    ariApprovedHours: null,
    hackatimeHours: null,
    creditsAwarded: null,
    unifiedAirtableRecordId: null,
    unifiedSentAt: null,
    unifiedError: "Airtable 422: Cannot parse value maker@example.com for field",
    reviewedAt: null,
    createdAt: new Date(0),
  } as Parameters<typeof serializeSubmission>[0]);
  expect(submission.unified?.error).not.toContain("maker@example.com");
});
