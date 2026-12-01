import { describe, expect, test } from "bun:test";
import { toExplorePage, toExploreProject } from "./exploreData";

const baseRow = {
  id: "project1",
  title: "glider",
  description: null,
  thumbnailUrl: null,
  demoUrl: null,
  githubUrl: null,
  track: "software",
  user: { slackId: null },
  submissions: [],
};

describe("toExploreProject", () => {
  test("uses the latest shipped hours and sums votes across ships", () => {
    const project = toExploreProject({
      ...baseRow,
      submissions: [
        { hackatimeHours: 4.66, _count: { votes: 3 } },
        { hackatimeHours: 2, _count: { votes: 5 } },
      ],
    });
    expect(project.hours).toBe(4.7);
    expect(project.votes).toBe(8);
  });

  test("falls back to a generic label without a display name", () => {
    expect(toExploreProject(baseRow).author).toBe("a maker");
  });

  test("leaves hours empty when nothing was recorded", () => {
    const project = toExploreProject(baseRow);
    expect(project.hours).toBeNull();
    expect(project.votes).toBe(0);
  });

  test("never shows the stored name and normalizes unknown tracks", () => {
    const project = toExploreProject({
      ...baseRow,
      track: "art",
      user: { slackId: null },
    });
    expect(project.author).toBe("a maker");
    expect(project.track).toBe("software");
  });
});

describe("toExploreProject links", () => {
  test("drops urls that are not http or https", () => {
    const project = toExploreProject({
      ...baseRow,
      demoUrl: "javascript:alert(1)",
      githubUrl: "https://github.com/hackclub/embassy",
      thumbnailUrl: "data:text/html,hi",
    });
    expect(project.demoUrl).toBeNull();
    expect(project.githubUrl).toBe("https://github.com/hackclub/embassy");
    expect(project.thumbnailUrl).toBeNull();
  });
});

describe("toExplorePage", () => {
  const rows = ["first", "second", "third"].map((id) => ({ ...baseRow, id }));

  test("hands back a cursor when an extra row came back", () => {
    const page = toExplorePage(rows, 2);
    expect(page.projects.map((project) => project.id)).toEqual([
      "first",
      "second",
    ]);
    expect(page.nextCursor).toBe("second");
  });

  test("stops paging when the rows fit in one page", () => {
    const page = toExplorePage(rows, 3);
    expect(page.projects).toHaveLength(3);
    expect(page.nextCursor).toBeNull();
  });
});

describe("toExploreProject author", () => {
  const slackNames = new Map([["U123", "ada lovelace"]]);

  test("uses the slack display name", () => {
    const project = toExploreProject(
      { ...baseRow, user: { slackId: "U123" } },
      slackNames,
    );
    expect(project.author).toBe("ada lovelace");
  });

  test("falls back to a neutral label when slack has none", () => {
    const project = toExploreProject(
      { ...baseRow, user: { slackId: "U999" } },
      slackNames,
    );
    expect(project.author).toBe("a maker");
  });
});
