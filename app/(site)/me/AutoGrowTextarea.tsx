"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithRef,
} from "react";

/** Keeps native textarea behavior while fitting both typed and loaded content. */
export default function AutoGrowTextarea({
  ref,
  onInput,
  style,
  ...props
}: ComponentPropsWithRef<"textarea">) {
  const areaRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => areaRef.current!, []);

  const resize = useCallback(() => {
    const area = areaRef.current;
    if (!area || !area.getClientRects().length) return;
    const computed = getComputedStyle(area);
    // Reset first so deleting text can shrink the field back to its rows/min-height.
    area.style.height = "auto";
    const padding = parseFloat(computed.paddingTop) + parseFloat(computed.paddingBottom);
    const border = parseFloat(computed.borderTopWidth) + parseFloat(computed.borderBottomWidth);
    const height = computed.boxSizing === "border-box"
      ? area.scrollHeight + border
      : area.scrollHeight - padding;
    area.style.height = `${Math.ceil(height)}px`;
  }, []);

  // Covers controlled updates, including programmatic markdown insertion. Width
    // changes are handled by the observer below rather than by re-running this.
  useLayoutEffect(resize);

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    let width = area.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const nextWidth = area.getBoundingClientRect().width;
      if (nextWidth !== width) {
        width = nextWidth;
        resize();
      }
    });
    observer.observe(area);
    let frame = 0;
    const afterReset = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(resize);
    };
    const form = area.form;
    form?.addEventListener("reset", afterReset);
    document.fonts.addEventListener("loadingdone", resize);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      form?.removeEventListener("reset", afterReset);
      document.fonts.removeEventListener("loadingdone", resize);
    };
  }, [resize]);

  return (
    <textarea
      {...props}
      ref={areaRef}
      style={{ ...style, resize: "none", overflowY: "hidden" }}
      onInput={(event) => {
        resize();
        onInput?.(event);
      }}
    />
  );
}
