import { describe, expect, it } from "bun:test";
import {
  parseProjectReturn,
  projectReturnReply,
  type ProjectReturnDeps,
  type ReturnCandidate,
} from "./slackProjectReturn";
import type { ReturnableSubmission } from "./services/project-return.service";

function submission(
  overrides: Partial<ReturnableSubmission> = {},
): ReturnableSubmission {
  return {
    id: "sub1",
    userId: "u1",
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

function makeDeps(candidates: Record<string, ReturnCandidate[]>) {
  const created: Record<string, unknown>[] = [];
  const deps: ProjectReturnDeps = {
    findBySlackId: async (slackId) =>
      ({
        UMAKER: { id: "u1", role: "USER" },
        UOTHER: { id: "u2", role: "USER" },
        UADMIN: { id: "admin", role: "SUPERADMIN" },
      })[slackId] ?? null,
    findByEmail: async (email) =>
      email === "maker@example.com" ? { id: "u1" } : null,
    listCandidates: async (userId) => candidates[userId] ?? [],
    createRequest: async (input) => {
      created.push(input);
      return "req1";
    },
  };
  return { deps, created };
}

const base = { channel: "C1" };

describe("parseProjectReturn", () => {
  it.each([
    ["return my project Star Map", "Star Map"],
    ['unsubmit my project "Star Map"', "Star Map"],
    ["please give back my ship Star Map", "Star Map"],
    ["send back the project Star Map", "Star Map"],
  ])("parses %s", (text, name) => {
    expect(parseProjectReturn({ text })).toEqual({
      projectName: name,
      target: { kind: "self" },
    });
  });

  it("reads a mention or email target", () => {
    expect(
      parseProjectReturn({
        text: "return project Star Map for",
        mentions: ["UMAKER"],
      })?.target,
    ).toEqual({
      kind: "slack",
      slackId: "UMAKER",
    });
    expect(
      parseProjectReturn({
        text: "return my project Star Map for <mailto:Maker@Example.com|Maker@Example.com>",
      })?.target,
    ).toEqual({ kind: "email", email: "maker@example.com" });
  });

  it("flags two targets as unclear", () => {
    expect(
      parseProjectReturn({
        text: "return the project Star Map",
        mentions: ["UA", "UB"],
      })?.target,
    ).toEqual({ kind: "unclear" });
  });

  it("ignores unrelated text", () => {
    expect(
      parseProjectReturn({ text: "when do I get a return on stamps?" }),
    ).toBeNull();
    expect(
      parseProjectReturn({ text: "how many hours is my project?" }),
    ).toBeNull();
  });
});

describe("projectReturnReply", () => {
  const star: ReturnCandidate = { title: "Star Map", submission: submission() };

  it("asks the maker to confirm with buttons", async () => {
    const { deps, created } = makeDeps({ u1: [star] });
    const reply = await projectReturnReply(
      {
        projectName: "star map",
        target: { kind: "self" },
        senderSlackId: "UMAKER",
        ...base,
      },
      deps,
    );
    expect(reply.kind).toBe("confirm");
    if (reply.kind !== "confirm") return;
    expect(JSON.stringify(reply.blocks)).toContain("Star Map");
    expect(JSON.stringify(reply.blocks)).toContain('"style":"primary"');
    expect(JSON.stringify(reply.blocks)).toContain("Cancel");
    expect(created).toEqual([
      {
        requesterSlackId: "UMAKER",
        requesterUserId: "u1",
        submissionId: "sub1",
        channelId: "C1",
      },
    ]);
  });

  it("refuses another maker aiming at someone else", async () => {
    const { deps, created } = makeDeps({ u1: [star] });
    const reply = await projectReturnReply(
      {
        projectName: "Star Map",
        target: { kind: "slack", slackId: "UMAKER" },
        senderSlackId: "UOTHER",
        ...base,
      },
      deps,
    );
    expect(reply).toEqual({
      kind: "text",
      text: "You can only return your own projects.",
    });
    expect(created).toHaveLength(0);
  });

  it("lets a superadmin target by mention or email without echoing the email", async () => {
    const { deps, created } = makeDeps({ u1: [star] });
    for (const target of [
      { kind: "slack", slackId: "UMAKER" } as const,
      { kind: "email", email: "maker@example.com" } as const,
    ]) {
      const reply = await projectReturnReply(
        { projectName: "Star Map", target, senderSlackId: "UADMIN", ...base },
        deps,
      );
      expect(reply.kind).toBe("confirm");
      expect(JSON.stringify(reply)).not.toContain("maker@example.com");
    }
    expect(created).toHaveLength(2);
    expect(created[0]).toMatchObject({
      requesterUserId: "admin",
      submissionId: "sub1",
    });
  });

  it("lists titles when nothing or several match", async () => {
    const { deps } = makeDeps({
      u1: [
        star,
        { title: "Star Chart", submission: submission({ id: "sub2" }) },
      ],
    });
    const none = await projectReturnReply(
      {
        projectName: "Moon",
        target: { kind: "self" },
        senderSlackId: "UMAKER",
        ...base,
      },
      deps,
    );
    expect(none.kind === "text" && none.text).toContain("Star Map");
    const several = await projectReturnReply(
      {
        projectName: "star",
        target: { kind: "self" },
        senderSlackId: "UMAKER",
        ...base,
      },
      deps,
    );
    expect(several.kind === "text" && several.text).toContain("Star Chart");
    expect(several.kind).toBe("text");
  });

  it.each([
    ["DRAFT", "isn't submitted"],
    ["FRAUD_REVIEW", "already been reviewed"],
    ["ACCEPTED", "already been reviewed"],
    ["REJECTED", "already been reviewed"],
  ])("replies why a %s ship cannot be returned", async (status, why) => {
    const { deps, created } = makeDeps({
      u1: [{ title: "Star Map", submission: submission({ status }) }],
    });
    const reply = await projectReturnReply(
      {
        projectName: "Star Map",
        target: { kind: "self" },
        senderSlackId: "UMAKER",
        ...base,
      },
      deps,
    );
    expect(reply.kind === "text" && reply.text).toContain(why);
    expect(created).toHaveLength(0);
  });

  it("says an unsubmitted project has nothing to return", async () => {
    const { deps } = makeDeps({
      u1: [{ title: "Star Map", submission: null }],
    });
    const reply = await projectReturnReply(
      {
        projectName: "Star Map",
        target: { kind: "self" },
        senderSlackId: "UMAKER",
        ...base,
      },
      deps,
    );
    expect(reply.kind === "text" && reply.text).toContain(
      "hasn't been submitted",
    );
  });

  it("serves a teammate through the project list like the maker", async () => {
    const { deps } = makeDeps({
      u2: [
        {
          title: "Star Map",
          submission: submission({ id: "sub9", userId: "u2" }),
        },
      ],
    });
    const reply = await projectReturnReply(
      {
        projectName: "Star Map",
        target: { kind: "self" },
        senderSlackId: "UOTHER",
        ...base,
      },
      deps,
    );
    expect(reply.kind).toBe("confirm");
  });

  it("refuses team ships", async () => {
    const { deps } = makeDeps({
      u1: [{ title: "Star Map", submission: submission({ teammateCount: 2 }) }],
    });
    const reply = await projectReturnReply(
      {
        projectName: "Star Map",
        target: { kind: "self" },
        senderSlackId: "UMAKER",
        ...base,
      },
      deps,
    );
    expect(reply.kind === "text" && reply.text).toContain("team review");
  });
});
