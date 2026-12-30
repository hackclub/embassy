import { describe, expect, it } from "bun:test";
import {
  classifyUser,
  renderCampaignMessage,
  renderCampaignBlocks,
  campaignMessageProblems,
  audienceBySegment,
  audienceRowsFor,
  audienceRowsForSegments,
  CAMPAIGN_MESSAGE_MAX_LENGTH,
  type AudienceRow,
} from "@/lib/slack-campaigns";

function row(overrides: Partial<AudienceRow>): AudienceRow {
  const now = new Date();
  return {
    id: "u1",
    slackId: "U1",
    createdAt: now,
    projectCount: 0,
    shipped: false,
    rejected: false,
    lastActivityAt: now,
    canBeStarter: false,
    ...overrides,
  };
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 3600 * 1000);
}

describe("classifyUser", () => {
  it("ships to SHIPPED before anything else", () => {
    expect(
      classifyUser(row({ shipped: true, rejected: true, projectCount: 3 })),
    ).toBe("SHIPPED");
  });

  it("rejects cleared-to-reject users who never shipped", () => {
    expect(classifyUser(row({ rejected: true, shipped: false }))).toBe("REJECTED");
  });

  it("labels long-inactive users LAPSED even with zero projects", () => {
    const result = classifyUser(
      row({ createdAt: daysAgo(40), lastActivityAt: daysAgo(35) }),
    );
    expect(result).toBe("LAPSED");
  });

  it("keeps a fresh signup with nothing as NEVER_STARTED", () => {
    expect(classifyUser(row({ createdAt: daysAgo(2), lastActivityAt: daysAgo(2) }))).toBe("NEVER_STARTED");
  });

  it("sorts unshipped project makers into PROJECT_NO_JOURNAL", () => {
    const result = classifyUser(
      row({ projectCount: 1, createdAt: daysAgo(5), lastActivityAt: daysAgo(3) }),
    );
    expect(result).toBe("PROJECT_NO_JOURNAL");
  });

  it("does not call an inactive-with-project user LAPSED when recent work exists", () => {
    const result = classifyUser(
      row({ projectCount: 1, createdAt: daysAgo(40), lastActivityAt: daysAgo(1) }),
    );
    expect(result).toBe("PROJECT_NO_JOURNAL");
  });
});

describe("audienceBySegment", () => {
  it("puts every row in exactly one bucket", () => {
    const rows = [
      row({ id: "a", shipped: true }),
      row({ id: "b", rejected: true }),
      row({ id: "c", projectCount: 1 }),
      row({ id: "d", projectCount: 1 }),
      row({ id: "e" }),
      row({ id: "f", createdAt: daysAgo(45), lastActivityAt: daysAgo(40) }),
    ];
    const grouped = audienceBySegment(rows);
    const total = Object.values(grouped).reduce((sum, group) => sum + group.length, 0);
    expect(total).toBe(rows.length);
    expect(grouped.SHIPPED.map((r) => r.id)).toEqual(["a"]);
    expect(grouped.REJECTED.map((r) => r.id)).toEqual(["b"]);
    expect(grouped.PROJECT_NO_JOURNAL.map((r) => r.id)).toEqual(["c", "d"]);
    expect(grouped.NEVER_STARTED.map((r) => r.id)).toEqual(["e"]);
    expect(grouped.LAPSED.map((r) => r.id)).toEqual(["f"]);
  });
});

describe("no project audience", () => {
  const rows = [
    row({ id: "new", canBeStarter: true, createdAt: daysAgo(0.5) }),
    row({ id: "week", canBeStarter: true, createdAt: daysAgo(7), lastActivityAt: daysAgo(7) }),
    row({ id: "old", canBeStarter: true, createdAt: daysAgo(60), lastActivityAt: daysAgo(60) }),
    row({ id: "maker", projectCount: 1, createdAt: daysAgo(7) }),
  ];
  const grouped = audienceBySegment(rows);

  it("holds everyone without a project after their first day, lapsed or not", () => {
    expect(audienceRowsFor("NO_PROJECT", grouped).map((r) => r.id)).toEqual(["week", "old"]);
  });

  it("does not add anyone twice to everyone or to a mixed audience", () => {
    expect(audienceRowsFor("ALL", grouped)).toHaveLength(rows.length);
    const mixed = audienceRowsForSegments(["LAPSED", "NO_PROJECT"], grouped).map((r) => r.id);
    expect(mixed.sort()).toEqual(["old", "week"]);
  });
});

describe("audienceRowsFor", () => {
  const rows = [
    row({ id: "shipped", shipped: true }),
    row({ id: "fresh" }),
    row({ id: "maker", projectCount: 1 }),
  ];
  const grouped = audienceBySegment(rows);

  it("unions every segment for ALL without duplicates", () => {
    const all = audienceRowsFor("ALL", grouped).map((r) => r.id);
    expect(all.sort()).toEqual(["fresh", "maker", "shipped"]);
  });

  it("returns only the asked-for segment otherwise", () => {
    expect(audienceRowsFor("NEVER_STARTED", grouped).map((r) => r.id)).toEqual([
      "fresh",
    ]);
  });
});

describe("renderCampaignMessage", () => {
  const context = {
    name: "Alex <b>",
    projectTitle: "Emoji City & more",
    projectCount: 2,
    daysSinceSignup: 12,
  };

  it("replaces every known variable", () => {
    const rendered = renderCampaignMessage(
      "Hey {name}, {projectTitle} is {projectCount} projects in after {daysSinceSignup} days.",
      context,
    );
    expect(rendered).toContain("Hey Alex");
    expect(rendered).toContain("2 projects");
    expect(rendered).toContain("after 12 days");
  });

  it("escapes user-provided name and project title for mrkdwn", () => {
    const rendered = renderCampaignMessage("{name} - {projectTitle}", context);
    expect(rendered).toBe("Alex &lt;b&gt; - Emoji City &amp; more");
  });

  it("defaults a missing projectTitle to 'your project'", () => {
    const rendered = renderCampaignMessage("Show us {projectTitle}!", {
      ...context,
      projectTitle: null,
    });
    expect(rendered).toBe("Show us your project!");
  });

  it("leaves unknown braces alone", () => {
    const rendered = renderCampaignMessage("Use {secret} wisely", context);
    expect(rendered).toBe("Use {secret} wisely");
  });
});

describe("campaignMessageProblems", () => {
  it("flags an empty message", () => {
    expect(campaignMessageProblems("   ").join()).toContain("empty");
  });

  it("flags a message over the Slack section limit", () => {
    const long = "x".repeat(CAMPAIGN_MESSAGE_MAX_LENGTH + 1);
    expect(campaignMessageProblems(long).join()).toContain("at most");
  });

  it("flags unknown variables", () => {
    const problems = campaignMessageProblems("Hi {name}, see {team} here");
    expect(problems.join()).toContain("{team}");
  });

  it("accepts a clean message", () => {
    expect(campaignMessageProblems("Hey {name}, ship {projectTitle}!")).toEqual([]);
  });
});

describe("renderCampaignBlocks", () => {
  const context = {
    name: "Sam",
    projectTitle: "Emoji City",
    projectCount: 2,
    daysSinceSignup: 12,
  };

  it("renders variables in nested block strings", () => {
    const blocks = [
      { type: "header", text: "Hi {name}" },
      {
        type: "actions",
        elements: [{ type: "button", text: { type: "plain_text", text: "{projectCount} projects" } }],
      },
    ];

    expect(renderCampaignBlocks(blocks, context)).toEqual([
      { type: "header", text: "Hi Sam" },
      {
        type: "actions",
        elements: [{ type: "button", text: { type: "plain_text", text: "2 projects" } }],
      },
    ]);
  });

  it("leaves the source blocks untouched", () => {
    const blocks = [{ type: "section", text: "{name}" }];
    renderCampaignBlocks(blocks, context);
    expect(blocks).toEqual([{ type: "section", text: "{name}" }]);
  });

  it("returns non-string values unchanged", () => {
    expect(renderCampaignBlocks({ count: 3, ok: true }, context)).toEqual({
      count: 3,
      ok: true,
    });
  });
});