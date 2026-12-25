import { useId } from "react";
import type { Theme, ThemePreference } from "./themes";

const dots = [
  [21, 12, 2],
  [21, 8, 2],
  [17, 12, 2],
  [18, 9, 1],
  [22, 6, 1],
  [14, 13, 1],
  [15, 10, 1],
  [11, 13, 1],
  [19, 6, 1],
] as const;

function Look({ theme }: { theme: Theme }) {
  return (
    <g data-theme={theme}>
      <rect width="30" height="20" fill="var(--themePage)" />
      <rect x="4" y="4" width="22" height="12" rx="1.5" fill="var(--themeCard)" />
      {dots.map(([x, y, size]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={size} height={size} fill="var(--themePixel)" fillOpacity={size === 1 ? 0.55 : 0.85} />
      ))}
    </g>
  );
}

// the homepage in small: page, one card and its pixels. following the device is half light, half dark
export default function ThemeTile({ theme }: { theme: ThemePreference }) {
  const clip = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 30 20"
      shapeRendering="crispEdges"
      className="block w-full rounded-lg"
    >
      {theme === "system" ? (
        <>
          <clipPath id={clip}>
            <path d="M18 0H30V20H12V16H13V12H14V9H15V6H16V3H17V0Z" />
          </clipPath>
          <Look theme="light" />
          <g clipPath={`url(#${clip})`}>
            <Look theme="dark" />
          </g>
        </>
      ) : (
        <Look theme={theme} />
      )}
    </svg>
  );
}
