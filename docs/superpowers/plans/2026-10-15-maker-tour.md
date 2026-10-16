# Maker tour on /me Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An interactive driver.js spotlight tour on `/me` that walks a new maker through creating a project, writing a journal, demoing shipping, and getting help.

**Architecture:** Pure step-definition module plus one client component that owns the driver instance. Advancement off live server props (project and journal counts) after revalidation. Dismissal in localStorage only.

**Tech Stack:** Next.js App Router, React 19, driver.js 1.x, bun test with renderToStaticMarkup pattern.

**Spec:** `docs/superpowers/specs/2026-10-15-maker-tour-design.md`

## Global Constraints

- No comments in `.ts`, `.tsx`, or `.css` files.
- No em dashes anywhere, including user-facing copy.
- Sentence case, plain words, contractions fine.
- One palette only (GOV.UK tokens in `app/globals.css`); no new hues.
- Never `git add -A`; stage explicit paths; commit with `--no-gpg-sign`; never push.
- Test timeout must be a CLI flag: `bun test --timeout 20000`.
- `prefers-reduced-motion` disables tour animation.

---

### Task 1: Revert the static welcome steps

**Files:**
- Modify via revert: `app/(site)/welcome/WelcomeSteps.tsx` (delete), `app/(site)/welcome/WelcomeSteps.test.tsx` (delete), `app/(site)/welcome/page.tsx`, `docs/PAGES.md`

**Interfaces:**
- Consumes: commit `39a2f91` exists on main.
- Produces: clean tree, `git log` shows the revert.

- [ ] **Step 1: Revert the commit**

```bash
git -c commit.gpgsign=false revert --no-edit 39a2f91
git status --short
```

- [ ] **Step 2: Verify the revert**

Run: `git show --stat HEAD | head -10`
Expected: the four welcome files touched, nothing else.

- [ ] **Step 3: Verify tests still pass**

Run: `bun test --timeout 20000 "app/(site)/welcome/"`
Expected: PASS (safeNext tests unaffected).

### Task 2: Install driver.js and load its CSS

**Files:**
- Modify: `package.json`, `bun.lock`, `app/layout.tsx`

**Interfaces:**
- Consumes: nothing.
- Produces: `driver` importable from `"driver.js"`; `driver.js/dist/driver.css` loaded once via the root layout.

- [ ] **Step 1: Install**

```bash
bun add driver.js
```

- [ ] **Step 2: Import the CSS in the root layout**

In `app/layout.tsx`, next to the existing CSS import:

```tsx
import "./globals.css";
import "driver.js/dist/driver.css";
```

- [ ] **Step 3: Verify the build still compiles**

Run: `bunx tsc --noEmit`
Expected: clean.

- [ ] **Step 4: Commit**

```bash
git add package.json bun.lock app/layout.tsx
git commit --no-gpg-sign -m "chore(tour): add driver.js and its CSS"
```

### Task 3: Stable tour selectors on live elements

**Files:**
- Modify: `app/(site)/me/NewProjectButton.tsx`, `app/(site)/me/ProjectCard.tsx`, `app/(site)/me/TicketStub.tsx`
- Create: `app/(site)/me/tourSteps.ts`
- Test: `app/(site)/me/tourSteps.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `TOUR_SELECTORS = { newProject: '[data-tour="new-project"]', openJournal: '[data-tour="open-journal"]', ticketStub: '[data-tour="ticket-stub"]' }` exported from `tourSteps.ts`; the three components render those attributes.

- [ ] **Step 1: Write the failing test**

```tsx
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import NewProjectButton from "./NewProjectButton";

describe("tour targets", () => {
  test("the create button carries its tour selector", () => {
    expect(renderToStaticMarkup(<NewProjectButton />)).toContain('data-tour="new-project"');
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `bun test --timeout 20000 app/\(site\)/me/tourSteps.test.ts`
Expected: FAIL with missing attribute. (Also add equivalent assertions for ProjectCard's journal button and TicketStub's root once they exist; the test file grows with this task.)

- [ ] **Step 3: Add the attributes**

`NewProjectButton.tsx`, both variants:

```tsx
data-tour="new-project"
```

`ProjectCard.tsx`, journal open button:

```tsx
<button
  type="button"
  onClick={openJournal}
  data-tour="open-journal"
```

`TicketStub.tsx`: read the file first, add `data-tour="ticket-stub"` to its outermost element.

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test --timeout 20000 app/\(site\)/me/tourSteps.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/\(site\)/me/NewProjectButton.tsx app/\(site\)/me/ProjectCard.tsx app/\(site\)/me/TicketStub.tsx app/\(site\)/me/tourSteps.test.ts
git commit --no-gpg-sign -m "feat(tour): stable selectors on tour targets"
```

### Task 4: Step definitions module

**Files:**
- Create: `app/(site)/me/tourSteps.ts` (holds `TOUR_SELECTORS` plus `buildTourSteps()`)
- Test: extend `app/(site)/me/tourSteps.test.ts`

**Interfaces:**
- Consumes: `TOUR_SELECTORS` from Task 3.
- Produces: `buildTourSteps()` returning five step configs in order (project, journal, ship, help, done) with exact copy; `TOUR_DONE_FLAG = "embassy-tour-done"`.

Step copy (exact):

1. Title "Make your first project", body "Describe what you are building and link the exact Hackatime project name, so your hours can be verified. Create it to move on."
2. Title "Write your first build log", body "Only journaled time counts toward review. Each entry captures the tracked time since your last one. Write one to move on."
3. Title "Ship it when ready", body "Tear the ticket stub on your project card and confirm. This is only a look: nothing here submits anything."
4. Title "Stuck on anything", body "Come say hi in #embassy on Slack or email passports@hackclub.com. We would love to hear from you." Centered popover, no element.
5. Title "You are set", body "That is the whole loop: project, build log, ship. The tour is over."

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, test } from "bun:test";
import { buildTourSteps, TOUR_DONE_FLAG } from "./tourSteps";

describe("buildTourSteps", () => {
  test("it returns five steps in maker order", () => {
    const titles = buildTourSteps().map((s) => s.popover?.title);
    expect(titles).toEqual([
      "Make your first project",
      "Write your first build log",
      "Ship it when ready",
      "Stuck on anything",
      "You are set",
    ]);
  });

  test("only the first two steps demand a real action", () => {
    const steps = buildTourSteps();
    expect(steps[0]?.requireAction).toBe("project");
    expect(steps[1]?.requireAction).toBe("journal");
    expect(steps[2]?.requireAction).toBeUndefined();
  });

  test("the dismissal flag is stable", () => {
    expect(TOUR_DONE_FLAG).toBe("embassy-tour-done");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `bun test --timeout 20000 app/\(site\)/me/tourSteps.test.ts`
Expected: FAIL with "not defined".

- [ ] **Step 3: Write the module**

```ts
export const TOUR_DONE_FLAG = "embassy-tour-done";

export const TOUR_SELECTORS = {
  newProject: '[data-tour="new-project"]',
  openJournal: '[data-tour="open-journal"]',
  ticketStub: '[data-tour="ticket-stub"]',
};

export type TourStep = {
  element?: string;
  popover: { title: string; description: string };
  requireAction?: "project" | "journal";
  waitForElement?: number;
};

export function buildTourSteps(): TourStep[] {
  return [
    {
      element: TOUR_SELECTORS.newProject,
      popover: {
        title: "Make your first project",
        description: "Describe what you are building and link the exact Hackatime project name, so your hours can be verified. Create it to move on.",
      },
      requireAction: "project",
      waitForElement: 5000,
    },
    {
      element: TOUR_SELECTORS.openJournal,
      popover: {
        title: "Write your first build log",
        description: "Only journaled time counts toward review. Each entry captures the tracked time since your last one. Write one to move on.",
      },
      requireAction: "journal",
      waitForElement: 5000,
    },
    {
      element: TOUR_SELECTORS.ticketStub,
      popover: {
        title: "Ship it when ready",
        description: "Tear the ticket stub on your project card and confirm. This is only a look: nothing here submits anything.",
      },
      waitForElement: 5000,
    },
    {
      popover: {
        title: "Stuck on anything",
        description: "Come say hi in #embassy on Slack or email passports@hackclub.com. We would love to hear from you.",
      },
    },
    {
      popover: {
        title: "You are set",
        description: "That is the whole loop: project, build log, ship. The tour is over.",
      },
    },
  ];
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `bun test --timeout 20000 app/\(site\)/me/tourSteps.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "app/(site)/me/tourSteps.ts" "app/(site)/me/tourSteps.test.ts"
git commit --no-gpg-sign -m "feat(tour): step definitions for the maker tour"
```

### Task 5: Tour runner component and page wiring

**Files:**
- Create: `app/(site)/me/MakerTour.tsx`
- Modify: `app/(site)/me/page.tsx`

**Interfaces:**
- Consumes: `buildTourSteps`, `TOUR_DONE_FLAG` from Task 4; `projectCount` and `journalCount` (sum of `journalEntries.length`) computed in `page.tsx`.
- Produces: `<MakerTour projectCount journalCount autoStart />` rendered in the `me-primary-actions` div next to `NewProjectButton`; renders nothing visible and starts on its own.

Behavior (exact):

- `autoStart` is true when the page loaded with zero projects.
- On mount, if `autoStart` and `localStorage.getItem(TOUR_DONE_FLAG)` is unset, start the driver.
- "Take the tour" always starts the driver on click.
- Skip, close, and done set the flag and destroy the driver.
- Guarded advance: step 0's Next stays put while `projectCount === 0`; step 1's Next stays put while `journalCount === 0`. Implement with driver-level `onNextClick` that calls `moveNext()` only when the matching prop is satisfied.
- Auto-advance: an effect watches `[projectCount, journalCount]`; when the awaited condition for the driver's current step becomes true, call `moveNext()` once (track the advanced-for state in a ref keyed by step index and counts).
- driver config: `showProgress: true`, `animate` false under `prefers-reduced-motion`, `popoverClass: "tour-popover"`, `overlayOpacity: 0.6`.
- driver.js is imported inside the client component (`import { driver } from "driver.js"`); the component returns `null` on the server path is impossible, it is a client component, so guard nothing for SSR beyond normal client-component rules.

- [ ] **Step 1: Write the failing test**

```tsx
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import MakerTour from "./MakerTour";

describe("MakerTour", () => {
  test("it always offers a manual start", () => {
    const html = renderToStaticMarkup(<MakerTour projectCount={0} journalCount={0} autoStart />);
    expect(html).toContain("Take the tour");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `bun test --timeout 20000 app/\(site\)/me/MakerTour.test.tsx`
Expected: FAIL with "not defined".

- [ ] **Step 3: Write the component** per the behavior above, and wire it into `page.tsx`:

```tsx
<div className="me-primary-actions flex flex-wrap items-center gap-3">
  <MessageEnvelope groups={noticeGroups} />
  <MakerTour projectCount={projectCount} journalCount={journalCount} autoStart={projectCount === 0} />
  <NewProjectButton />
</div>
```

`journalCount` in `page.tsx`:

```tsx
const journalCount = projects.reduce((sum, p) => sum + p.journalEntries.length, 0);
```

- [ ] **Step 4: Run the tests**

Run: `bun test --timeout 20000 app/\(site\)/me/MakerTour.test.tsx app/\(site\)/me/tourSteps.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "app/(site)/me/MakerTour.tsx" "app/(site)/me/MakerTour.test.tsx" "app/(site)/me/page.tsx"
git commit --no-gpg-sign -m "feat(tour): runner component with action-driven advance"
```

### Task 6: Tour styling and verification

**Files:**
- Modify: `app/globals.css`

**Interfaces:**
- Consumes: `popoverClass: "tour-popover"` from Task 5.
- Produces: blurred dark overlay, popover in GOV.UK tokens and inconsolata, focus-visible outlines kept.

CSS (append to `app/globals.css`, no comments):

```css
.driver-overlay {
  backdrop-filter: blur(6px);
}
.tour-popover.driver-popover {
  background: #ffffff;
  border: 2px solid #0b0c0c;
  border-radius: 0;
  color: #0b0c0c;
  font-family: var(--font-inconsolata);
}
.tour-popover .driver-popover-title {
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.tour-popover .driver-popover-progress-text {
  font-size: 0.75rem;
}
```

- [ ] **Step 1: Add the CSS.**
- [ ] **Step 2: Run full verification.**

Run: `bunx tsc --noEmit`
Expected: clean.

Run: `bun run lint`
Expected: 0 errors (warnings at or below the pre-existing baseline).

Run: `bun test --timeout 20000`
Expected: only the pre-existing `readTrackedTime missing-vs-zero` interference failures and 3 errors, matching the clean-tree baseline.

Run: `bun run build`
Expected: success.

- [ ] **Step 3: Commit.**

```bash
git add app/globals.css
git commit --no-gpg-sign -m "feat(tour): blurred overlay and token-matched popover"
```
