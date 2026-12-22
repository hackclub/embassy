'use client';

import { useEffect, useRef } from 'react';

// font widths vary too much to guess from the length, so measure and shrink
export default function FitName({
  name,
  className,
  as: Element = 'h1'
}: {
  name: string;
  className: string;
  as?: 'h1' | 'span';
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const heading = headingRef.current;
    if (!heading?.parentElement) return;
    const fit = () => {
      heading.style.fontSize = '';
      const size = parseFloat(getComputedStyle(heading).fontSize);
      const over = heading.scrollWidth / heading.clientWidth;
      if (over > 1) heading.style.fontSize = `${Math.floor(size / over)}px`;
    };
    fit();
    void document.fonts.ready.then(fit);
    const sizes = new ResizeObserver(fit);
    sizes.observe(heading.parentElement);
    return () => sizes.disconnect();
  }, [name, className]);

  return (
    <Element ref={headingRef} className={`${className} block overflow-hidden whitespace-nowrap`}>
      {name}
    </Element>
  );
}
