"use client";

import { useEffect, useRef } from "react";

/**
 * The modal shell for every project popup: the box, its accessible name, the
 * receipt's reference strip, and the title row with the close button.
 *
 * "New project" is the reference receipt. Submit and the reviewer's note are the
 * same kind of thing, so they share this shell. The portal target stays with
 * the caller.
 *
 * `aria-modal="true"` tells assistive tech to ignore everything outside the
 * dialog, but that promise is only kept if keyboard focus cannot leave either.
 * This shell therefore owns the full modal contract: focus moves in on open,
 * Tab cycles inside, Escape closes, and focus returns to whatever opened it.
 */

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export default function TicketDialog({
  variant,
  title,
  label,
  onClose,
  children,
}: {
  /**
   * project — the standard receipt: new project, submit, edit
   * paper   — the build-log sheet, which draws its own close and no title
   */
  variant: "project" | "paper";
  /** Omitted for the paper sheet, which supplies its own header. */
  title?: React.ReactNode;
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  // Keep the latest onClose without re-running the key handler on every render.
  // Updated in an effect rather than during render: writing a ref while
  // rendering is what react-hooks/refs rejects.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    // Defined inside the effect so it closes over `panel` directly: reading
    // panelRef.current here is fine (effects and event handlers are not
    // render), whereas a useCallback holding the ref trips react-hooks/refs.
    const focusables = (): HTMLElement[] =>
      Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
    // Whatever opened the dialog gets focus back when it closes.
    const opener = document.activeElement as HTMLElement | null;

    // Prefer the first real control; fall back to the panel itself so focus is
    // at least inside the dialog rather than left behind on the page.
    const first = focusables()[0] ?? panel;
    first.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const items = focusables();
      if (items.length === 0) {
        // Nothing focusable inside: keep focus on the dialog itself.
        event.preventDefault();
        panel!.focus();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (!firstItem || !lastItem) {
        event.preventDefault();
        panel!.focus();
        return;
      }
      const active = document.activeElement;

      if (event.shiftKey && (active === firstItem || active === panel)) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && active === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);

  const cls =
    variant === "paper"
      ? "gl-modal gl-modal--wide gl-modal--journal"
      : "gl-modal gl-modal--wide gl-modal--journal gl-modal--ticket";

  return (
    <div
      ref={panelRef}
      className={cls}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      // Focusable as a last-resort target so the trap above always has a
      // position to hold; not reachable by Tab thanks to tabIndex={-1}.
      tabIndex={-1}
      onClick={(e) => e.stopPropagation()}
    >
      {title && (
        <div className="gl-head">
          <h2 className="gl-title">{title}</h2>
          <button type="button" onClick={onClose} className="gl-close" aria-label="Close">
            ×
          </button>
        </div>
      )}
      {children}
    </div>
  );
}