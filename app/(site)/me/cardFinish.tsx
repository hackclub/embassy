export const cardClass =
  "relative isolate block rounded-2xl bg-[#d9d9d9] p-4 font-polysans text-govuk-black focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:bg-[#1c1c1c]";

const metalSheen = [
  "linear-gradient(115deg, transparent 22%, rgba(255, 255, 255, 0.85) 34%, transparent 41%, transparent 56%, rgba(255, 255, 255, 0.55) 62%, transparent 68%)",
  "linear-gradient(180deg, rgba(255, 255, 255, 0.35), transparent 45%, rgba(0, 0, 0, 0.12))",
];

const metalSheenDark = [
  "linear-gradient(115deg, transparent 22%, rgba(255, 255, 255, 0.1) 34%, transparent 41%, transparent 56%, rgba(255, 255, 255, 0.06) 62%, transparent 68%)",
  "linear-gradient(180deg, rgba(255, 255, 255, 0.05), transparent 45%, rgba(0, 0, 0, 0.25))",
];

export type Metal = { light: string; dark: string };

export const guidesMetal: Metal = {
  light: [
    ...metalSheen,
    "repeating-radial-gradient(circle at 88% 18%, rgba(140, 50, 100, 0.2) 0 1px, transparent 1px 6px)",
    "repeating-radial-gradient(circle at 10% 115%, rgba(140, 50, 100, 0.14) 0 1px, transparent 1px 8px)",
    "linear-gradient(115deg, #c4bcc2 0%, #f0a8cb 18%, #efe6eb 34%, #f6c3db 52%, #d3cad0 66%, #eeb3d2 82%, #b3a9b0 100%)",
  ].join(", "),
  dark: [
    ...metalSheenDark,
    "repeating-radial-gradient(circle at 88% 18%, rgba(240, 140, 190, 0.1) 0 1px, transparent 1px 6px)",
    "repeating-radial-gradient(circle at 10% 115%, rgba(240, 140, 190, 0.07) 0 1px, transparent 1px 8px)",
    "linear-gradient(115deg, #2a2127 0%, #4d2b3f 18%, #2d252a 34%, #4a2a3c 52%, #251f23 66%, #462a3a 82%, #1e1a1d 100%)",
  ].join(", "),
};

export const passportMetal: Metal = {
  light: [
    ...metalSheen,
    "repeating-conic-gradient(from 0deg at 88% 55%, rgba(30, 50, 120, 0.14) 0deg 1deg, transparent 1deg 5deg)",
    "repeating-linear-gradient(0deg, rgba(30, 50, 120, 0.07) 0 1px, transparent 1px 4px)",
    "linear-gradient(115deg, #b9c2cf 0%, #a9c1ea 18%, #e8edf4 34%, #b7cbef 52%, #ccd3dc 66%, #a8bfe8 82%, #aab3bf 100%)",
  ].join(", "),
  dark: [
    ...metalSheenDark,
    "repeating-conic-gradient(from 0deg at 88% 55%, rgba(140, 170, 255, 0.09) 0deg 1deg, transparent 1deg 5deg)",
    "repeating-linear-gradient(0deg, rgba(140, 170, 255, 0.05) 0 1px, transparent 1px 4px)",
    "linear-gradient(115deg, #1f2530 0%, #27395c 18%, #232832 34%, #2a3c62 52%, #20242d 66%, #263759 82%, #1c2028 100%)",
  ].join(", "),
};

export const notificationMetal: Metal = {
  light: [
    ...metalSheen,
    "repeating-linear-gradient(90deg, rgba(40, 90, 70, 0.08) 0 1px, transparent 1px 3px)",
    "linear-gradient(115deg, #b8c4bd 0%, #a6dcc3 18%, #e7efea 34%, #b9e4d0 52%, #ccd4cf 66%, #a3d6bf 82%, #a9b4ae 100%)",
  ].join(", "),
  dark: [
    ...metalSheenDark,
    "repeating-linear-gradient(90deg, rgba(120, 220, 180, 0.05) 0 1px, transparent 1px 3px)",
    "linear-gradient(115deg, #1f2823 0%, #1f4535 18%, #232b27 34%, #1f4234 52%, #202723 66%, #1e4033 82%, #1b211e 100%)",
  ].join(", "),
};

export const streakMetal: Metal = {
  light: [
    ...metalSheen,
    "repeating-radial-gradient(circle at 50% 50%, rgba(150, 80, 20, 0.16) 0 1px, transparent 1px 5px)",
    "linear-gradient(115deg, #cfc2b3 0%, #f3c58f 18%, #f4ece2 34%, #f6cf9e 52%, #d8cdbf 66%, #efbd84 82%, #b9ad9f 100%)",
  ].join(", "),
  dark: [
    ...metalSheenDark,
    "repeating-radial-gradient(circle at 50% 50%, rgba(255, 180, 100, 0.08) 0 1px, transparent 1px 5px)",
    "linear-gradient(115deg, #2b241c 0%, #4d3921 18%, #2e2820 34%, #4b3822 52%, #26211b 66%, #483620 82%, #1d1a16 100%)",
  ].join(", "),
};

export const asideMetal: Metal = {
  light: [
    ...metalSheen,
    "repeating-linear-gradient(45deg, rgba(80, 60, 140, 0.07) 0 1px, transparent 1px 6px)",
    "repeating-linear-gradient(-45deg, rgba(80, 60, 140, 0.07) 0 1px, transparent 1px 6px)",
    "linear-gradient(115deg, #bfbcc9 0%, #c6b7ee 18%, #ebe8f2 34%, #cdc0f1 52%, #d0cdd8 66%, #bfaeea 82%, #aca8b8 100%)",
  ].join(", "),
  dark: [
    ...metalSheenDark,
    "repeating-linear-gradient(45deg, rgba(180, 160, 255, 0.05) 0 1px, transparent 1px 6px)",
    "repeating-linear-gradient(-45deg, rgba(180, 160, 255, 0.05) 0 1px, transparent 1px 6px)",
    "linear-gradient(115deg, #25232d 0%, #372b52 18%, #292733 34%, #352a4f 52%, #24222c 66%, #34294d 82%, #1f1d27 100%)",
  ].join(", "),
};

export function MetalFinish({ layers }: { layers: Metal }) {
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 rounded-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.9),inset_0_-1px_0_rgba(0,0,0,0.2)] dark:hidden"
        style={{ backgroundImage: layers.light }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 hidden rounded-2xl shadow-[inset_0_1px_0_rgba(255,255,255,0.12),inset_0_-1px_0_rgba(0,0,0,0.5)] dark:block"
        style={{ backgroundImage: layers.dark }}
      />
    </>
  );
}

export const ordersMetal: Metal = {
  light: [
    ...metalSheen,
    "repeating-linear-gradient(0deg, rgba(40, 40, 50, 0.06) 0 1px, transparent 1px 3px)",
    "linear-gradient(115deg, #c2c3c7 0%, #d4d6de 18%, #f1f1f3 34%, #dcdee5 52%, #cdced2 66%, #d0d2da 82%, #a9aaaf 100%)",
  ].join(", "),
  dark: [
    ...metalSheenDark,
    "repeating-linear-gradient(0deg, rgba(220, 220, 235, 0.04) 0 1px, transparent 1px 3px)",
    "linear-gradient(115deg, #222326 0%, #34363d 18%, #26272a 34%, #33353c 52%, #222326 66%, #31333a 82%, #1c1d20 100%)",
  ].join(", "),
};

export const pillClass =
  "rounded-full bg-[#fdf8fa]/90 px-2.5 py-1 font-inconsolata text-xs font-bold tabular-nums text-govuk-black shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_2px_rgba(0,0,0,0.2)] dark:bg-[#1f1b22]/90 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_1px_2px_rgba(0,0,0,0.5)]";

export const projectsMetal: Metal = {
  light: [
    ...metalSheen,
    "repeating-linear-gradient(135deg, rgba(140, 30, 30, 0.08) 0 1px, transparent 1px 5px)",
    "linear-gradient(115deg, #c9bbbb 0%, #f0a1a1 18%, #f3e9e9 34%, #f2b5b0 52%, #d6cbcb 66%, #ec9c96 82%, #b4a7a7 100%)",
  ].join(", "),
  dark: [
    ...metalSheenDark,
    "repeating-linear-gradient(135deg, rgba(255, 130, 120, 0.05) 0 1px, transparent 1px 5px)",
    "linear-gradient(115deg, #2a2020 0%, #4f2524 18%, #2d2424 34%, #4c2726 52%, #261f1f 66%, #482423 82%, #1e1919 100%)",
  ].join(", "),
};

export function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5"
      fill="none"
    >
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8 4.5V8l2.25 1.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export const slickPanelClass =
  "rounded-2xl border border-black/10 bg-white/90 font-polysans text-govuk-black shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:border-white/10 dark:bg-[#1c1c1f]/90 dark:text-white";

export const slickPillClass =
  "rounded-lg bg-black/[0.05] px-2.5 py-1 font-polysans text-xs font-medium text-govuk-black transition-colors hover:bg-black/[0.09] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-govuk-blue dark:bg-white/[0.07] dark:text-white dark:hover:bg-white/[0.12]";
