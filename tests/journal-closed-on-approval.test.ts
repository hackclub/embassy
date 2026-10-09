import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ProjectCardData } from "../app/(site)/me/ProjectCard";
import { ProjectRow, toProjectCardData } from "../app/(site)/me/projectData";

const ME_ACTIONS = readFileSync(join(import.meta.dir, "..", "app", "actions", "me.ts"), "utf8");

/**
 * Approval is the end of a project. An entry written afterwards would land in
 * a ledger that reviewers already settled against, and editing one rewrites
 * the hours the maker was credited, so both write paths are clamped shut the
 * moment an accepted submission exists. The page only hides the affordance;
 * the server is what actually enforces it, because a form is not the only way
 * to reach an action.
 */
describe("an approved project's build log is closed", () => {
  const createBlock = ME_ACTIONS.slice(
    ME_ACTIONS.indexOf("async function createJournalData("),
    ME_ACTIONS.indexOf("function claimMessage("),
  );

  const updateBlock = ME_ACTIONS.slice(
    ME_ACTIONS.indexOf("export async function updateJournalAction("),
    ME_ACTIONS.indexOf("export async function deleteJournalAction("),
  );

  test("creating an entry refuses a project with an accepted submission", () => {
    expect(createBlock).toContain('where: { status: "ACCEPTED" }');
    expect(createBlock).toContain("This project has been approved");
  });

  test("editing an entry refuses a project with an accepted submission", () => {
    expect(updateBlock).toContain('where: { status: "ACCEPTED" }');
    expect(updateBlock).toContain("This project has been approved");
  });

  test("the clamp sits before the write, not after it", () => {
    // A guard placed after `prisma.project.update` would let the transaction
    // commit and only then refuse, which is the same as no guard at all.
    const afterWrite = updateBlock.slice(updateBlock.indexOf("prisma.$transaction("));
    expect(afterWrite).not.toContain('where: { status: "ACCEPTED" }');
    expect(updateBlock.indexOf('where: { status: "ACCEPTED" }')).toBeLessThan(
      updateBlock.indexOf("prisma.$transaction("),
    );
  });

  test("a card is flagged closed only once a submission is accepted", () => {
    const base: ProjectRow = {
      id: "p1",
      title: "Kyoumi",
      description: null,
      githubUrl: null,
      demoUrl: null,
      hackatimeProjects: [],
      aiDeclaration: null,
      thumbnailUrl: null,
      journalEntries: [],
      submissions: [
        {
          status: "DRAFT",
          reviewReason: null,
          hackatimeHours: null,
          ariSendError: null,
          creditsAwarded: null,
          ariDecision: null,
          unifiedError: null,
        },
      ],
    };

    const open = toProjectCardData(base);
    expect(open.journalClosed).toBe(false);

    const submitted = toProjectCardData({
      ...base,
      submissions: [{ ...base.submissions[0]!, status: "SUBMITTED" }],
    });
    // Still open: a project awaiting a decision is not finished, so the maker
    // keeps logging while the reviewer reads.
    expect(submitted.journalClosed).toBe(false);

    const accepted = toProjectCardData({
      ...base,
      submissions: [{ ...base.submissions[0]!, status: "ACCEPTED" }],
    });
    expect(accepted.journalClosed).toBe(true);
  });

  test("the card type carries the flag the writer branches on", () => {
    const card: ProjectCardData = { ...emptyCard(), journalClosed: true };
    expect(card.journalClosed).toBe(true);
  });
});

function emptyCard(): ProjectCardData {
  return {
    id: "p1",
    title: "Kyoumi",
    description: null,
    githubUrl: null,
    demoUrl: null,
    hackatimeProjects: [],
    aiDeclaration: null,
    thumbnailUrl: null,
    submissionStatus: "ACCEPTED",
    reviewReason: null,
    hackatimeHours: null,
    ariSendError: null,
    creditsAwarded: null,
    ariDecision: null,
    unifiedError: null,
    journalClosed: false,
    journalEntries: [],
  };
}
