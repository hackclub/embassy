import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import TicketDialog from "./TicketDialog";

function shell({ variant, title }: {
  variant: "project" | "paper";
  title?: string;
}) {
  return renderToStaticMarkup(
    <TicketDialog variant={variant} title={title} label="l" onClose={() => {}}>
      <p>body</p>
    </TicketDialog>,
  );
}

function chromeOf(variant: "project" | "paper", title: string) {
  return shell({ variant, title })
    .replace(/aria-label="l"/, "")
    .replace(/<h2[^>]*>[\s\S]*?<\/h2>/, "<h2/>")
    .replace(/aria-label="Close"/, "")
    .replace(/>[^<>]*</g, "><")
    .trim();
}

const NEW_PROJECT = { variant: "project", title: "New project" } as const;
const SUBMIT = { variant: "project", title: "Submit kyoumi" } as const;
const EDIT = { variant: "project", title: "Edit project" } as const;

describe("TicketDialog", () => {
  it("gives every project receipt the same shell", () => {
    const a = chromeOf(NEW_PROJECT.variant, NEW_PROJECT.title);
    expect(chromeOf(SUBMIT.variant, SUBMIT.title)).toBe(a);
    expect(chromeOf(EDIT.variant, EDIT.title)).toBe(a);
  });

  it("uses the standard receipt: cream paper, wide", () => {
    const html = shell(NEW_PROJECT);
    expect(html).toContain('class="gl-modal gl-modal--wide gl-modal--journal gl-modal--ticket"');
  });

  it("has no reference strip and no punched edges", () => {
    const html = shell(SUBMIT);
    expect(html).not.toContain("project-ticket-meta");
    expect(html).not.toContain("Project no.");
    expect(html).not.toContain("mask");
  });

  it("keeps edit on the standard receipt, not a narrower legacy one", () => {
    expect(shell(EDIT)).toContain('class="gl-modal gl-modal--wide gl-modal--journal gl-modal--ticket"');
  });

  it("reserves the paper sheet for the build log, which draws its own header", () => {
    const html = shell({ variant: "paper" });
    expect(html).toContain("gl-modal--journal");
    expect(html).not.toContain("gl-modal--ticket");
    expect(html).not.toContain("gl-head");
    expect(html).not.toContain('aria-label="Close"');
  });

  it("always exposes a labelled, modal dialog to assistive tech", () => {
    const html = renderToStaticMarkup(
      <TicketDialog variant="project" title="t" label="Reviewer's note for kyoumi" onClose={() => {}}>
        b
      </TicketDialog>,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("Reviewer&#x27;s note for kyoumi");
  });

  it("gives the close button an accessible name", () => {
    expect(shell(NEW_PROJECT)).toContain('aria-label="Close"');
  });
});
