import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import TicketDialog from "./TicketDialog";

// "New project" is the reference receipt. Submit, Edit and the reviewer's note
// are the same kind of popup, so they must render the same shell — previously
// they were hand-copied with a different class list, which is how they drifted.
// This pins the shared chrome so a future edit can't quietly restyle one of them.
function shell({ variant, title, reference }: {
  variant: "project" | "paper";
  title?: string;
  reference?: string;
}) {
  return renderToStaticMarkup(
    <TicketDialog
      variant={variant}
      title={title}
      reference={reference}
      label="l"
      onClose={() => {}}
    >
      <p>body</p>
    </TicketDialog>,
  );
}

/** Everything except the per-dialog text: wrapper, a11y attrs, structure. */
function chromeOf(variant: "project" | "paper", title: string, reference: string) {
  return shell({ variant, title, reference })
    .replace(/aria-label="l"/, "")
    .replace(/<h2[^>]*>[\s\S]*?<\/h2>/, "<h2/>")
    .replace(/aria-label="Close"/, "")
    .replace(/>[^<>]*</g, "><")
    .trim();
}

const NEW_PROJECT = { variant: "project", title: "New project", reference: "New project" } as const;
const SUBMIT = { variant: "project", title: "Submit kyoumi", reference: "Project no. ABC123" } as const;
const EDIT = { variant: "project", title: "Edit project", reference: "Project no. ABC123" } as const;
const REASON = { variant: "project", title: "kyoumi — reviewer's note", reference: "Review" } as const;

describe("TicketDialog", () => {
  it("gives every project receipt the same shell", () => {
    const a = chromeOf(NEW_PROJECT.variant, NEW_PROJECT.title, NEW_PROJECT.reference);
    expect(chromeOf(SUBMIT.variant, SUBMIT.title, SUBMIT.reference)).toBe(a);
    expect(chromeOf(EDIT.variant, EDIT.title, EDIT.reference)).toBe(a);
    expect(chromeOf(REASON.variant, REASON.title, REASON.reference)).toBe(a);
  });

  it("uses the standard receipt: cream paper, punched edges, wide", () => {
    const html = shell(NEW_PROJECT);
    // Exactly New project's class list, which is the thing that drifted.
    expect(html).toContain('class="gl-modal gl-modal--wide gl-modal--journal gl-modal--ticket"');
  });

  it("carries the receipt's dashed reference strip", () => {
    const html = shell(SUBMIT);
    expect(html).toContain("project-ticket-meta");
    expect(html).toContain("Project no. ABC123");
  });

  it("omits the strip when there is no reference", () => {
    expect(shell({ variant: "project", title: "t" })).not.toContain("project-ticket-meta");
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
