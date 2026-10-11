import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ME_ACTIONS = readFileSync(
  join(import.meta.dir, "..", "app", "actions", "me.ts"),
  "utf8",
);
const PROJECT_FORM = readFileSync(
  join(import.meta.dir, "..", "app", "(site)", "me", "ProjectForm.tsx"),
  "utf8",
);
const PROJECT_CARD = readFileSync(
  join(import.meta.dir, "..", "app", "(site)", "me", "ProjectCard.tsx"),
  "utf8",
);

const createBlock = ME_ACTIONS.slice(
  ME_ACTIONS.indexOf("async function createProjectData("),
  ME_ACTIONS.indexOf("export async function createProjectAction("),
);
const updateBlock = ME_ACTIONS.slice(
  ME_ACTIONS.indexOf("export async function updateProjectAction("),
  ME_ACTIONS.indexOf("export async function deleteProjectAction("),
);

describe("the chosen project type survives a save", () => {
  test("the parsed track is carried into the written data", () => {
    // It was validated and then dropped, so every save silently forced software.
    expect(createBlock).toContain("track: parsed.data.track");
  });

  test("an edit writes the same object it parsed, track included", () => {
    expect(updateBlock).toContain("? parsed.data");
    expect(updateBlock).toContain(": omitHackatimeProjects(parsed.data)");
  });

  test("the edit form opens on the project's stored type", () => {
    expect(PROJECT_CARD).toContain("track: project.track");
  });

  test("the type field is bound to state, so a change reaches the server", () => {
    expect(PROJECT_FORM).toContain('name="track"');
    expect(PROJECT_FORM).toContain("value={track}");
    expect(PROJECT_FORM).toContain("setTrack(e.target.value as ProjectTrack)");
  });
});
