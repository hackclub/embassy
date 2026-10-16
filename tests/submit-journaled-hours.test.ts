import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SUBMIT_ACTIONS = readFileSync(join(import.meta.dir, "..", "app", "actions", "submissions.ts"), "utf8");
const PROJECT_CARD = readFileSync(join(import.meta.dir, "..", "app", "(site)", "me", "ProjectCard.tsx"), "utf8");

const submitBlock = SUBMIT_ACTIONS.slice(
  SUBMIT_ACTIONS.indexOf("export async function submitProjectAction("),
  SUBMIT_ACTIONS.indexOf("export async function retryAriSendAction("),
);

describe("submissions record journaled time only", () => {
  test("the recorded hours are the claimed journal sum, not the swept total", () => {
    expect(submitBlock).toContain("hackatimeHours: Math.round((claimedSeconds / 3600) * 100) / 100");
    expect(submitBlock).not.toContain("swept?.unclaimedSeconds");
  });

  test("the unjournaled gap is refused before anything is swept or created", () => {
    const refusal = submitBlock.indexOf("throw new UnjournaledTimeRefusal(claimedSeconds, unjournaled)");
    expect(refusal).toBeGreaterThan(-1);
    expect(refusal).toBeLessThan(submitBlock.indexOf("await sweepUnclaimedSecondsInTx"));
    expect(refusal).toBeLessThan(submitBlock.indexOf("tx.submission.create"));
  });

  test("the refusal carries the figures the dialog shows", () => {
    expect(submitBlock).toContain("journaledSeconds: error.journaledSeconds");
    expect(submitBlock).toContain("unjournaledSeconds: error.unjournaledSeconds");
  });

  test("a confirmed resubmit skips the warning", () => {
    expect(submitBlock).toContain('parsed.data.confirmUnjournaled !== "yes"');
    expect(PROJECT_CARD).toContain('formData.set("confirmUnjournaled", "yes")');
  });
});
