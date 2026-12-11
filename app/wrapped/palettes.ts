export type SlideId =
  | "intro"
  | "hours"
  | "busiestDay"
  | "months"
  | "streak"
  | "ships"
  | "journal"
  | "stamps"
  | "community"
  | "persona"
  | "summary";

export type WrappedPalette = {
  base: string;
  ink: string;
  accent: string;
};

export const palettes: Record<SlideId | "start", WrappedPalette> = {
  start: { base: "#CDF564", ink: "#1A1A1A", accent: "#F037A5" },
  intro: { base: "#2D46B9", ink: "#F2F2F2", accent: "#CDF564" },
  hours: { base: "#CDF564", ink: "#1A1A1A", accent: "#2D46B9" },
  busiestDay: { base: "#FF4632", ink: "#1A1A1A", accent: "#FFF6A8" },
  months: { base: "#1E3264", ink: "#CDF564", accent: "#F037A5" },
  streak: { base: "#F037A5", ink: "#FFF6A8", accent: "#1E3264" },
  ships: { base: "#FFC864", ink: "#2D1B4E", accent: "#F037A5" },
  journal: { base: "#191414", ink: "#F037A5", accent: "#CDF564" },
  stamps: { base: "#A0C3D2", ink: "#1E3264", accent: "#FF4632" },
  community: { base: "#7358FF", ink: "#FFFFFF", accent: "#CDF564" },
  persona: { base: "#CDF564", ink: "#1A1A1A", accent: "#F037A5" },
  summary: { base: "#1E3264", ink: "#CDF564", accent: "#F037A5" }
};

export function paletteStyle(palette: WrappedPalette): React.CSSProperties {
  return {
    color: palette.ink,
    "--wrappedBase": palette.base,
    "--wrappedInk": palette.ink,
    "--wrappedAccent": palette.accent
  } as React.CSSProperties;
}
