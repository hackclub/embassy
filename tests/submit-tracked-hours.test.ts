import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SUBMIT_ACTIONS = readFileSync(join(import.meta.dir, "..", "app", "actions", "submissions.ts"), "utf8");
const PROJECT_CARD = readFileSync(join(import.meta.dir, "..", "app", "(site)", "me", "ProjectCard.tsx"), "utf8");

const submitBlock = SUBMIT_ACTIONS.slice(
  SUBMIT_ACTIONS.indexOf("export async function submitProjectAction("),
  SUBMIT_ACTIONS.indexOf("export async function retryAriSendAction("),
);

describe("submissions record live tracked time", () => {
  test("the recorded hours are the reread Hackatime total", () => {
    expect(submitBlock).toContain(
      "hackatimeHours: Math.round((rereadTotal / 3600) * 100) / 100",
    );
    expect(submitBlock).not.toContain("journalEntry.aggregate");
  });

  test("the tracked total is swept into journal accounting before the row is created", () => {
    const sweep = submitBlock.indexOf("await sweepUnclaimedSecondsInTx");
    expect(sweep).toBeGreaterThan(-1);
    expect(sweep).toBeLessThan(submitBlock.indexOf("tx.submission.create"));
  });

  test("there is no journal gate or confirmation path", () => {
    expect(submitBlock).not.toContain("UnjournaledTimeRefusal");
    expect(submitBlock).not.toContain("confirmUnjournaled");
    expect(submitBlock).not.toContain("unjournaledSeconds");
    expect(PROJECT_CARD).not.toContain("UnjournaledWarning");
    expect(PROJECT_CARD).not.toContain("confirmUnjournaled");
  });
});
