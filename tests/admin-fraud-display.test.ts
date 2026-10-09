import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

const DETAIL_PAGE = readFileSync(
  join(ROOT, "app/(admin)/admin/projects/[id]/page.tsx"),
  "utf8",
);
const LIST_PAGE = readFileSync(
  join(ROOT, "app/(admin)/admin/projects/page.tsx"),
  "utf8",
);
const LIST_CLIENT = readFileSync(
  join(ROOT, "app/(admin)/admin/projects/AdminProjectsClient.tsx"),
  "utf8",
);

describe("admin submission detail reads the stored fraud breakdown", () => {
  it("selects every fraud column it renders", () => {
    for (const column of [
      "ariFraudVerdict",
      "ariFraudTrustScore",
      "ariFraudChecks",
      "ariFraudCheckedAt",
    ]) {
      expect(DETAIL_PAGE).toContain(`${column}: true`);
    }
  });

  it("renders one line per stored check", () => {
    expect(DETAIL_PAGE).toContain("fraudChecks(s).map");
    expect(DETAIL_PAGE).toContain("{check.slack_id ?? \"unidentified identity\"}");
  });

  it("does not trust the Json column uncritically", () => {
    expect(DETAIL_PAGE).toContain("Array.isArray(raw)");
  });
});

describe("admin submission list surfaces a fraud failure", () => {
  it("carries the fraud fields from the query to the row", () => {
    expect(LIST_PAGE).toContain("ariFraudVerdict: true");
    expect(LIST_PAGE).toContain("ariFraudTrustScore: true");
    expect(LIST_PAGE).toContain("fraudVerdict: submission.ariFraudVerdict");
    expect(LIST_PAGE).toContain("fraudTrustScore: submission.ariFraudTrustScore");
  });

  it("marks a failed verdict on the row, not only on the detail page", () => {
    expect(LIST_CLIENT).toContain('submission.fraudVerdict === "failed"');
    expect(LIST_CLIENT).toContain("fraudVerdict: string | null");
    expect(LIST_CLIENT).toContain("fraudTrustScore");
    // The rendered copy, so deleting the block breaks the test rather than
    // leaving a dangling type.
    expect(LIST_CLIENT).toContain("Fraud check failed");
  });
});
