"use client";

import Shape from "../Shape";
import SlideFrame from "../SlideFrame";
import Words from "../Words";
import { wrappedYear } from "../wrappedFormat";

export default function IntroSlide() {
  const [first, second] = [String(wrappedYear).slice(0, 2), String(wrappedYear).slice(2)];
  return (
    <SlideFrame>
      <Shape
        pulse
        className="-right-24 top-[34%] size-64"
        shapeClassName="rounded-full bg-[var(--wrappedAccent)]"
      />
      <p className="text-xl font-bold">hey maker.</p>
      <h2 className="wrapped-display text-[62cqw] leading-[0.76]">
        <span className="block">
          <Words text={first} delay={0.1} />
        </span>
        <span className="wrapped-outline block">
          <Words text={second} delay={0.3} />
        </span>
      </h2>
      <p className="wrapped-display text-5xl leading-[0.9]">
        <Words text="your year, wrapped." delay={0.7} />
      </p>
      <p className="wrapped-blink text-base font-bold">tap to keep going</p>
    </SlideFrame>
  );
}
