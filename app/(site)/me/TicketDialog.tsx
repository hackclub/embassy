"use client";

import { useEffect, useRef } from "react";
import type { Metal } from "./cardFinish";

const focusableSelector = [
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
  className,
  finish,
}: {
  variant: "project" | "paper";
  title?: React.ReactNode;
  label: string;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  finish?: Metal;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;

    const focusables = (): HTMLElement[] =>
      Array.from(panel.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (element) => element.offsetParent !== null || element === document.activeElement,
      );
    const opener = document.activeElement as HTMLElement | null;

    const first = focusables()[0] ?? panel;
    first.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (event.target instanceof Element && event.target.closest("[data-picker-open]")) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const items = focusables();
      if (items.length === 0) {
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
      ? `gl-modal gl-modal--wide gl-modal--journal${className ? ` ${className}` : ""}`
      : `gl-modal gl-modal--wide gl-modal--journal gl-modal--ticket${className ? ` ${className}` : ""}`;

  return (
    <div
      ref={panelRef}
      className={cls}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      onClick={(event) => event.stopPropagation()}
      style={
        finish
          ? ({
              "--plate-light": finish.light,
              "--plate-dark": finish.dark,
            } as React.CSSProperties)
          : undefined
      }
    >
      {title && (
        <div className="gl-head">
          <h2 className="gl-title">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="gl-close"
            aria-label="Close"
          >
            ×
          </button>
        </div>
      )}
      {children}
    </div>
  );
}
