import {
  BAND_ROWS,
  BAND_COLS,
  BAND_CELL,
  buildBandMask,
} from "@/lib/pixel/ditherBand";

/**
 * Static cream→ink ordered-dither band for the hero fallback (no WebGL2 /
 * reduced motion). Same shared mask as the live sim band; the twinkle cells
 * just sit at their base state. Ink is black, or GOV.UK green when the hero
 * is in "govuk" tone. The string is pure-derived, so it is cached per tone.
 */
const cachedSvg: Record<"ink" | "govuk", string | null> = { ink: null, govuk: null };

function getSvgUrl(tone: "ink" | "govuk"): string {
  if (cachedSvg[tone]) return cachedSvg[tone]!;
  const ink = tone === "govuk" ? "#006B3F" : "#000";
  const mask = buildBandMask(BAND_ROWS, BAND_COLS);
  const rects: string[] = [];
  for (let row = 0; row < BAND_ROWS; row++) {
    for (let col = 0; col < BAND_COLS; col++) {
      const v = mask[row * BAND_COLS + col]!;
      if (v === 255 || v === 170) {
        rects.push(
          `<rect x="${col * BAND_CELL}" y="${row * BAND_CELL}" width="${BAND_CELL}" height="${BAND_CELL}" fill="${ink}"/>`
        );
      }
    }
  }
  const w = BAND_COLS * BAND_CELL;
  const h = BAND_ROWS * BAND_CELL;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#fffbf1"/>${rects.join("")}</svg>`;
  cachedSvg[tone] = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  return cachedSvg[tone]!;
}

export default function DitherBand({
  tone = "ink",
}: {
  tone?: "ink" | "govuk";
}) {
  const url = getSvgUrl(tone);
  const w = BAND_COLS * BAND_CELL;
  const h = BAND_ROWS * BAND_CELL;
  return (
    <div
      aria-hidden="true"
      style={{
        height: `${h}px`,
        backgroundImage: url,
        backgroundRepeat: "repeat-x",
        backgroundSize: `${w}px ${h}px`,
        backgroundPosition: "bottom left",
        imageRendering: "pixelated",
        backgroundColor: "#fffbf1",
      }}
    />
  );
}
