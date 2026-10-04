"use client";

import { useEffect, useRef } from "react";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/**
 * Keeps keyboard focus inside a panel for as long as it is mounted.
 *
 * `aria-modal="true"` is a promise to assistive tech that everything outside the
 * dialog can be ignored. That promise is only true if focus cannot physically
 * escape either, and without this a keyboard user tabs straight out of the
 * dialog and onto the page that AT has just been told does not exist.
 *
 * TicketDialog implements the same contract inline for its own shell. This hook
 * exists for the modals that draw a different surface and so cannot reuse that
 * shell, rather than pasting a second copy of the traversal.
 *
 * `closeOnEscape: false` for a modal the user is required to answer: there is
 * nowhere to go, so Escape must not dismiss it.
 */
export function useModalFocus<T extends HTMLElement>(
  closeOnEscape: boolean,
  onClose?: () => void,
) {
  const panelRef = useRef<T>(null);
  // Keep the latest onClose without re-running the key handler every render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    // Defined inside the effect so it closes over `panel` directly.
    const focusables = (): HTMLElement[] =>
      Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );

    // Whatever had focus gets it back on unmount.
    const opener = document.activeElement as HTMLElement | null;

    // Prefer the first real control, fall back to the panel itself so focus is
    // at least inside the dialog rather than left behind on the page. The panel
    // needs tabIndex -1 for that to be focusable.
    if (!panel.hasAttribute("tabindex")) panel.setAttribute("tabindex", "-1");
    (focusables()[0] ?? panel).focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && closeOnEscape) {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;

      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        panel!.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        panel!.focus();
        return;
      }
      const active = document.activeElement;

      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [closeOnEscape]);

  return panelRef;
}
