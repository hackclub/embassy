import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import PendingLabel from "./PendingLabel";

const CELL = "col-start-1 row-start-1";

function spans(pending: boolean) {
  const html = renderToStaticMarkup(
    <PendingLabel pending={pending} label="Ordering...">
      Confirm order
    </PendingLabel>,
  );
  return html.match(/<span[^>]*>(?:(?!<\/span>).)*<\/span>/g) ?? [];
}

function idle(pending: boolean) {
  return spans(pending).find((s) => s.includes("Confirm order")) ?? "";
}

function busy(pending: boolean) {
  return spans(pending).find((s) => s.includes("Ordering...")) ?? "";
}

describe("PendingLabel", () => {
  it("pins both labels to the same cell so the visible one stays centred", () => {
    for (const pending of [false, true]) {
      expect(idle(pending)).toContain(CELL);
      expect(busy(pending)).toContain(CELL);
    }
  });

  it("hides exactly one label at a time", () => {
    expect(idle(false)).not.toContain("invisible");
    expect(busy(false)).toContain("invisible");
    expect(idle(true)).toContain("invisible");
    expect(busy(true)).not.toContain("invisible");
  });

  it("hides the whole label from assistive tech while the button is busy", () => {
    const outer = (pending: boolean) =>
      spans(pending)[0]?.match(/aria-hidden="(\w+)"/)?.[1];
    expect(outer(true)).toBe("true");
    expect(outer(false)).toBe("false");
  });
});