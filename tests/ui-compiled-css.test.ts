import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

const REPO = join(import.meta.dir, "..");

let compiled: string | undefined;

async function css(): Promise<string> {
  if (compiled) return compiled;
  const source = await readFile(join(REPO, "app", "globals.css"), "utf8");
  const result = await postcss([tailwind()]).process(source, {
    from: join(REPO, "app", "globals.css"),
  });
  compiled = result.css;
  return compiled;
}

function declarationsFor(selector: string, output: string): string[] {
  const found: string[] = [];
  let from = 0;
  for (;;) {
    const at = output.indexOf(selector, from);
    if (at === -1) break;
    const open = output.indexOf("{", at);
    const close = output.indexOf("}", open);
    if (open === -1 || close === -1) break;
    found.push(output.slice(open + 1, close));
    from = close;
  }
  return found.flatMap((body) =>
    body
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean),
  );
}

test("the stylesheet compiles", async () => {
  const output = await css();
  expect(output.length).toBeGreaterThan(50_000);
  expect(output).toContain("--govuk-focus");
});

test("the mandatory focus pair is in the base layer for buttons", async () => {
  const output = await css();
  const declarations = declarationsFor("button:focus-visible", output);
  expect(declarations).toContain("outline: 3px solid var(--govuk-focus)");
  expect(declarations).toContain("box-shadow: 0 0 0 2px var(--govuk-black)");
});

test("the checkbox compiles to the focus pair, not to an outline-only ring", async () => {
  const output = await css();
  const outline = declarationsFor(
    ".focus-visible\\:\\[outline\\:3px_solid_var\\(--govuk-focus\\)\\]:focus-visible",
    output,
  );
  expect(outline).toEqual(["outline: 3px solid var(--govuk-focus)"]);

  const edge = declarationsFor(
    ".focus-visible\\:shadow-\\[0_0_0_2px_var\\(--govuk-black\\)\\]:focus-visible",
    output,
  );
  expect(edge.join(" ")).toContain("0 0 0 2px var(--tw-shadow-color, var(--govuk-black))");
  expect(edge.join(" ")).toContain("box-shadow:");
});

test("the checkbox hit area is 44 by 44 around a 16px box", async () => {
  const output = await css();
  const hit = declarationsFor(".after\\:-inset-3\\.5::after", output);
  expect(hit).toContain("inset: calc(var(--spacing) * -3.5)");
  const match = /--spacing:\s*([\d.]+)(px|rem)/.exec(output);
  expect(match).not.toBeNull();
  const unitPx = match![2] === "rem" ? 16 : 1;
  const spacing = Number(match![1]) * unitPx;
  const box = spacing * 4;
  const hitArea = box + spacing * 3.5 * 2;
  expect(hitArea).toBe(44);
});

test("the touch button size compiles to 44px, not to a class that resolves to nothing", async () => {
  const output = await css();
  expect(declarationsFor(".h-11", output)).toContain(
    "height: calc(var(--spacing) * 11)",
  );
  expect(declarationsFor(".min-w-11", output)).toContain(
    "min-width: calc(var(--spacing) * 11)",
  );
  expect(declarationsFor(".size-11", output)).toEqual([
    "width: calc(var(--spacing) * 11)",
    "height: calc(var(--spacing) * 11)",
  ]);
});

test("the badge variants resolve to the console status tokens", async () => {
  const output = await css();
  for (const tone of ["warning", "info", "success", "danger", "neutral"]) {
    expect(declarationsFor(`.bg-status-${tone}-bg`, output)).toHaveLength(1);
    expect(declarationsFor(`.text-status-${tone}-fg`, output)).toHaveLength(1);
    expect(declarationsFor(`.border-status-${tone}-border`, output)).toHaveLength(1);
  }
  expect(declarationsFor(".text-govuk-grey-4", output)).toHaveLength(1);
  expect(declarationsFor(".border-govuk-grey-2", output)).toHaveLength(1);
});

test("no console badge class falls back to a raw Tailwind palette step", async () => {
  const source = await readFile(
    join(REPO, "components", "console", "status-badge.tsx"),
    "utf8",
  );
  expect(source).not.toMatch(/\b(?:bg|text|border)-(?:amber|sky|emerald|red|zinc)-\d{2,3}\b/);
});

test("the base layer focus selector list still omits checkboxes, which is why the component carries the pair", async () => {
  const output = await css();
  const baseBlock = output.slice(
    output.indexOf("button:focus-visible") - 400,
    output.indexOf("button:focus-visible") + 300,
  );
  expect(baseBlock).not.toContain('input[type="checkbox"]');
});