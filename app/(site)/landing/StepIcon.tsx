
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
  clock: (
    <>
      <rect x="3" y="2" width="10" height="12" fill={NAVY} />
      <rect x="4" y="3" width="8" height="10" fill="#fff" />
      <rect x="7" y="5" width="2" height="4" fill={NAVY} />
      <rect x="7" y="7" width="3" height="2" fill={NAVY} />
      <rect x="7" y="3" width="2" height="2" fill={GREEN} />
    </>
  ),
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
