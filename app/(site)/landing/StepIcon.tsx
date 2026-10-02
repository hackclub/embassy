/**
 * Pixel icons for the "How it works" steps.
 *
 * Inline SVG on a 16x16 integer grid with `crispEdges` rather than shipped PNGs:
 * they stay sharp at any size, take the palette from currentColor, and need no
 * asset pipeline. `shape-rendering="crispEdges"` is what makes it read as pixel
 * art instead of smoothed vector shapes.
 */

type IconName =
  | "idea"
  | "build"
  | "clock"
  | "ship"
  | "review"
  | "reward";

const NAVY = "currentColor";
const YELLOW = "var(--embassy-yellow)";
const GREEN = "var(--embassy-green)";

const PATHS: Record<IconName, React.ReactNode> = {
  // Lightbulb: glass on top, two screw threads under it.
  idea: (
    <>
      <rect x="6" y="1" width="4" height="1" fill={YELLOW} />
      <rect x="4" y="2" width="8" height="1" fill={YELLOW} />
      <rect x="3" y="3" width="10" height="1" fill={YELLOW} />
      <rect x="3" y="4" width="10" height="3" fill={YELLOW} />
      <rect x="5" y="7" width="6" height="1" fill={YELLOW} />
      <rect x="6" y="8" width="4" height="2" fill={NAVY} />
      <rect x="7" y="10" width="2" height="2" fill={NAVY} />
      <rect x="7" y="5" width="2" height="2" fill="#fff" />
    </>
  ),
  // Hammer: head across the top, handle down-right.
  build: (
    <>
      <rect x="2" y="3" width="7" height="3" fill={NAVY} />
      <rect x="8" y="4" width="3" height="2" fill={NAVY} />
      <rect x="7" y="6" width="2" height="2" fill={NAVY} />
      <rect x="9" y="8" width="2" height="2" fill={NAVY} />
      <rect x="11" y="10" width="2" height="2" fill={NAVY} />
      <rect x="13" y="12" width="2" height="2" fill={GREEN} />
    </>
  ),
  // Clock: square face, hands at ten and two.
  clock: (
    <>
      <rect x="3" y="2" width="10" height="12" fill={NAVY} />
      <rect x="4" y="3" width="8" height="10" fill="#fff" />
      <rect x="7" y="5" width="2" height="4" fill={NAVY} />
      <rect x="7" y="7" width="3" height="2" fill={NAVY} />
      <rect x="7" y="3" width="2" height="2" fill={GREEN} />
    </>
  ),
  // Rocket: nose cone, body, two fins, flame.
  ship: (
    <>
      <rect x="7" y="1" width="2" height="2" fill={NAVY} />
      <rect x="6" y="3" width="4" height="2" fill={NAVY} />
      <rect x="5" y="5" width="6" height="5" fill={NAVY} />
      <rect x="6" y="6" width="4" height="3" fill="#fff" />
      <rect x="3" y="7" width="2" height="3" fill={NAVY} />
      <rect x="11" y="7" width="2" height="3" fill={NAVY} />
      <rect x="6" y="10" width="4" height="2" fill={YELLOW} />
      <rect x="7" y="12" width="2" height="3" fill={YELLOW} />
    </>
  ),
  // Magnifier over a sheet: the reviewer reads what you shipped.
  review: (
    <>
      <rect x="2" y="2" width="9" height="9" fill={NAVY} />
      <rect x="3" y="3" width="7" height="7" fill="#fff" />
      <rect x="4" y="5" width="5" height="1" fill={NAVY} />
      <rect x="4" y="7" width="5" height="1" fill={NAVY} />
      <rect x="9" y="10" width="2" height="2" fill={NAVY} />
      <rect x="11" y="12" width="3" height="2" fill={GREEN} />
    </>
  ),
  // Passport book with the yellow h, matching the hero illustration.
  reward: (
    <>
      <rect x="3" y="1" width="10" height="14" fill={NAVY} />
      <rect x="4" y="2" width="8" height="12" fill={GREEN} />
      <rect x="6" y="5" width="4" height="2" fill={YELLOW} />
      <rect x="6" y="7" width="2" height="4" fill={YELLOW} />
      <rect x="8" y="7" width="2" height="4" fill={YELLOW} />
      <rect x="6" y="9" width="4" height="2" fill={YELLOW} />
      <rect x="2" y="4" width="1" height="8" fill={NAVY} />
    </>
  ),
};

export default function StepIcon({
  name,
  width = 32,
  height = 32,
  className = "",
}: {
  name: IconName;
  width?: number;
  height?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={width}
      height={height}
      aria-hidden="true"
      focusable="false"
      shapeRendering="crispEdges"
      className={className}
    >
      {PATHS[name]}
    </svg>
  );
}

export type { IconName };
