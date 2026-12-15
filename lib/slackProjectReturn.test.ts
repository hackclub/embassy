import { describe, expect, it } from "bun:test";
import {
  parseProjectReturn,
  projectReturnReply,
  type ProjectReturnRequest,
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

function makeDeps(
  candidates: Record<string, ReturnCandidate[]>,
  everyone: ReturnCandidate[] = [],
) {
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
    searchProjects: async (name) =>
      everyone.filter((candidate) =>
        candidate.title.toLowerCase().includes(name.toLowerCase()),
      ),
    displayName: async (slackId) =>
      ({ UMAKER: "starfox", UOTHER: "otter" })[slackId ?? ""] ?? null,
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
  const star: ReturnCandidate = {
    title: "Star Map",
    makerSlackId: "UMAKER",
    submission: submission(),
  };
  const ask = (
    projectName: string,
    senderSlackId: string,
    target: ProjectReturnRequest["target"] = { kind: "self" },
  ) => ({ projectName, target, senderSlackId, ...base });

  it("refuses a maker returning their own project", async () => {
    const { deps, created } = makeDeps({ u1: [star] }, [star]);
    const reply = await projectReturnReply(ask("Star Map", "UMAKER"), deps);
    expect(reply.kind === "text" && reply.text).toContain("superadmins");
    expect(created).toHaveLength(0);
  });

  it("refuses a teammate or a maker aiming at someone else", async () => {
    const { deps, created } = makeDeps({ u1: [star] }, [star]);
    for (const request of [
      ask("Star Map", "UOTHER"),
      ask("Star Map", "UOTHER", { kind: "slack", slackId: "UMAKER" }),
    ]) {
      const reply = await projectReturnReply(request, deps);
      expect(reply.kind === "text" && reply.text).toContain("superadmins");
    }
    expect(created).toHaveLength(0);
  });

  it("finds one project by name alone and confirms with the slack name", async () => {
    const { deps, created } = makeDeps({}, [star]);
    const reply = await projectReturnReply(ask("star map", "UADMIN"), deps);
    expect(reply.kind).toBe("confirm");
    if (reply.kind !== "confirm") return;
    const blocks = JSON.stringify(reply.blocks);
    expect(blocks).toContain("Star Map");
    expect(blocks).toContain("starfox");
    expect(blocks).toContain('"style":"primary"');
    expect(blocks).toContain("Cancel");
    expect(created).toEqual([
      {
        requesterSlackId: "UADMIN",
        requesterUserId: "admin",
        submissionId: "sub1",
        channelId: "C1",
      },
    ]);
  });

  it("falls back to a neutral label, never a real name or email", async () => {
    const { deps } = makeDeps({}, [{ ...star, makerSlackId: "UUNKNOWN" }]);
    const reply = await projectReturnReply(ask("Star Map", "UADMIN"), deps);
    expect(reply.kind).toBe("confirm");
    const out = JSON.stringify(reply);
    expect(out).toContain("a maker");
    expect(out).not.toContain("@example.com");
  });

  it("prefers an exact title over a longer one that contains it", async () => {
    const { deps } = makeDeps({}, [
      {
        ...star,
        title: "Star Map Pro",
        submission: submission({ id: "sub2" }),
      },
      star,
    ]);
    const reply = await projectReturnReply(ask("Star Map", "UADMIN"), deps);
    expect(reply.kind === "confirm" && reply.requestId).toBe("req1");
  });

  it("lists several matches with slack names and asks for a mention", async () => {
    const { deps, created } = makeDeps({}, [
      star,
      {
        title: "Star Chart",
        makerSlackId: "UOTHER",
        submission: submission({ id: "sub2" }),
      },
      {
        title: "Star Dust",
        makerSlackId: null,
        submission: submission({ id: "sub3" }),
      },
    ]);
    const reply = await projectReturnReply(ask("star", "UADMIN"), deps);
    expect(reply.kind).toBe("text");
    const text = reply.kind === "text" ? reply.text : "";
    expect(text).toContain("Star Map, by starfox");
    expect(text).toContain("Star Chart, by otter");
    expect(text).toContain("Star Dust, by a maker");
    expect(text).toContain("mentioning the maker");
    expect(created).toHaveLength(0);
  });

  it("says so when nothing matches", async () => {
    const { deps, created } = makeDeps({}, [star]);
    const reply = await projectReturnReply(ask("Moon", "UADMIN"), deps);
    expect(reply.kind === "text" && reply.text).toContain(
      "couldn't find a project",
    );
    expect(created).toHaveLength(0);
  });

  it("still narrows by mention or email without echoing the email", async () => {
    const { deps, created } = makeDeps({ u1: [star] });
    for (const target of [
      { kind: "slack", slackId: "UMAKER" } as const,
      { kind: "email", email: "maker@example.com" } as const,
    ]) {
      const reply = await projectReturnReply(
        ask("Star Map", "UADMIN", target),
        deps,
      );
      expect(reply.kind).toBe("confirm");
      expect(JSON.stringify(reply)).not.toContain("maker@example.com");
    }
    expect(created).toHaveLength(2);
  });

  it("asks for one person when several are named", async () => {
    const { deps } = makeDeps({}, [star]);
    const reply = await projectReturnReply(
      ask("Star Map", "UADMIN", { kind: "unclear" }),
      deps,
    );
    expect(reply.kind === "text" && reply.text).toContain("exactly one person");
  });

  it.each([
    ["DRAFT", "isn't submitted"],
    ["FRAUD_REVIEW", "already been reviewed"],
    ["ACCEPTED", "already been reviewed"],
    ["REJECTED", "already been reviewed"],
  ])("replies why a %s ship cannot be returned", async (status, why) => {
    const { deps, created } = makeDeps({}, [
      { ...star, submission: submission({ status }) },
    ]);
    const reply = await projectReturnReply(ask("Star Map", "UADMIN"), deps);
    expect(reply.kind === "text" && reply.text).toContain(why);
    expect(created).toHaveLength(0);
  });

  it("says an unsubmitted project has nothing to return", async () => {
    const { deps } = makeDeps({}, [{ ...star, submission: null }]);
    const reply = await projectReturnReply(ask("Star Map", "UADMIN"), deps);
    expect(reply.kind === "text" && reply.text).toContain(
      "hasn't been submitted",
    );
  });

  it("refuses ships a reviewer picked up and team ships", async () => {
    const { deps } = makeDeps({}, [
      { ...star, submission: submission({ ariPhase: "under_review" }) },
    ]);
    const picked = await projectReturnReply(ask("Star Map", "UADMIN"), deps);
    expect(picked.kind === "text" && picked.text).toContain("ask staff");
    const team = makeDeps({}, [
      { ...star, submission: submission({ teammateCount: 2 }) },
    ]);
    const reply = await projectReturnReply(
      ask("Star Map", "UADMIN"),
      team.deps,
    );
    expect(reply.kind === "text" && reply.text).toContain("team review");
  });
});
