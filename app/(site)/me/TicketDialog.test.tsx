import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import TicketDialog from "./TicketDialog";

// New project, Submit and Edit are the same kind of popup, so they must render
// the same shell — previously they were hand-copied with a different class list,
// which is how they drifted. This pins the shared chrome so a future edit can't
// quietly restyle one of them.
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

/** Everything except the per-dialog text: wrapper, a11y attrs, structure. */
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
    // Exactly New project's class list, which is the thing that drifted.
    expect(html).toContain('class="gl-modal gl-modal--wide gl-modal--journal gl-modal--ticket"');
  });

  it("has no reference strip and no punched edges", () => {
    // The "Project no. …" heading and the top/bottom perforation were both cut:
    // the first was noise on a dialog that already names the project in its
    // title, the second read as a torn edge with nothing to tear.
    const html = shell(SUBMIT);
    expect(html).not.toContain("project-ticket-meta");
    expect(html).not.toContain("Project no.");
    // gl-modal--ticket must not mask itself: a mask would re-introduce them.
    expect(html).not.toContain("mask");
  });

  it("keeps edit on the standard receipt, not a narrower legacy one", () => {
    // Edit used to be the odd one out at 38rem, which read as a different
    // dialog from New project / Submit.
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
