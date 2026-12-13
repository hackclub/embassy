"use client";

import FlagField from "./FlagField";
import UvReveal, { type UvInk } from "./UvReveal";

const homePattern = [
  "radial-gradient(ellipse at 50% 40%, #fff 30%, transparent 75%)",
  "repeating-radial-gradient(circle at 0% 0%, rgba(210, 80, 150, 0.09) 0 1px, transparent 1px 14px)",
  "repeating-radial-gradient(circle at 100% 100%, rgba(210, 80, 150, 0.08) 0 1px, transparent 1px 18px)",
  "radial-gradient(ellipse at 0% 0%, rgba(255, 175, 210, 0.35), transparent 55%)",
  "radial-gradient(ellipse at 100% 100%, rgba(255, 175, 210, 0.3), transparent 55%)",
].join(", ");

const homePatternDark = [
  "radial-gradient(ellipse at 50% 40%, #0b0c0c 30%, transparent 75%)",
  "repeating-radial-gradient(circle at 0% 0%, rgba(230, 110, 170, 0.07) 0 1px, transparent 1px 14px)",
  "repeating-radial-gradient(circle at 100% 100%, rgba(230, 110, 170, 0.06) 0 1px, transparent 1px 18px)",
  "radial-gradient(ellipse at 0% 0%, rgba(190, 70, 130, 0.16), transparent 55%)",
  "radial-gradient(ellipse at 100% 100%, rgba(190, 70, 130, 0.14), transparent 55%)",
].join(", ");

const homeInks: UvInk[] = [
  {
    image: "/passportBackground.webp",
    size: "1100px auto",
    opacity: 0.3,
    blend: "multiply",
    className: "dark:opacity-[0.1]! dark:mix-blend-screen!",
    filter:
      "grayscale(1) contrast(1.4) sepia(1) hue-rotate(215deg) saturate(2.5)",
  },
];

export default function MeBackdrop({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`relative isolate min-h-screen overflow-hidden bg-white dark:bg-[#0b0c0c] ${className ?? ""}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 dark:hidden"
        style={{ backgroundImage: homePattern }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden dark:block"
        style={{ backgroundImage: homePatternDark }}
      />
      <UvReveal inks={homeInks}>
        <FlagField />
      </UvReveal>
      <div className="relative z-10 mx-auto max-w-7xl">{children}</div>
    </section>
  );
}
