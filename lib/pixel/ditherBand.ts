/**
 * Ordered-dither band math, lifted from the site2026 glider sim
 * (buildDitherMask in gliderSim.ts) so the hero's static fallback band is
 * literally the same dither as the live sim band: same 16×16 Bayer matrix,
 * same pow-ramp, same wobble waterline, same near-threshold "twinkle"
 * marking.
 *
 * Mask values match the sim's encoding:
 *   0 = empty, 85 = empty but near threshold (may twinkle on),
 *   170 = ink near threshold (may twinkle off), 255 = ink.
 */

export const BAND_COLS = 16;
/** matches gliderSim's DITHER_BAND_ROWS — trimmed 30 → 20 for a calmer
 *  cream→black transition */
export const BAND_ROWS = 20;
export const BAND_CELL = 10;

function buildBayer(size: number): number[][] {
  if (size === 1) return [[0]];
  const half = buildBayer(size / 2);
  const m: number[][] = [];
  for (let y = 0; y < size; y++) {
    m.push([]);
    for (let x = 0; x < size; x++) {
      const quadrant = (y < size / 2 ? 0 : 2) + (x < size / 2 ? 0 : 1);
      m[y]!.push(
        half[y % (size / 2)]![x % (size / 2)]! * 4 + [0, 2, 3, 1][quadrant]!
      );
    }
  }
  return m;
}

const BAYER = buildBayer(16);
const BAYER_MAX = 16 * 16;
const SOLID_LEVEL = 0.92;
const RAMP_EASE = 2.0;
const WOBBLE_AMP = 0.3;
const WOBBLE_SCALE = 11;
const THRESHOLD_JITTER = 4;
const TWINKLE_TOL = 6 / 64;

function hash2(x: number, y: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}


function valueNoise(x: number, seed: number) {
  const i = Math.floor(x);
  const f = x - i;
  const smooth = f * f * (3 - 2 * f);
  return hash2(i, seed) * (1 - smooth) + hash2(i + 1, seed) * smooth;
}

function waterline(col: number) {
  return (
    valueNoise(col / WOBBLE_SCALE, 3) * 0.68 +
    valueNoise(col / (WOBBLE_SCALE * 0.37) + 11.3, 12) * 0.32
  );
}

/**
 * Density shaping for the ramp. Defaults reproduce the original band exactly
 * (hero fallback + footer seam are pixel-identical). Fields stretched over
 * tall areas (the footer body) override it so the progression stays legible
 * at that height: start structured (not empty), pass through the boring
 * uniform-checker mid densities quickly, end dense at the bottom.
 */
export type BandProfile = {
  /** level at the very top, 0..1 (default 0 = band behaviour) */
  floor?: number;
  /** level at the very bottom; keep below SOLID_LEVEL to end in dense
   *  halftone instead of full ink */
  ceiling?: number;
  /** curvature of the sparse→dense progression (default RAMP_EASE = 2.0) */
  ease?: number;
};

export function buildBandMask(
  rows: number,
  cols: number,
  profile: BandProfile = {},
): Uint8Array {
  const floor = profile.floor ?? 0;
  const ceiling = profile.ceiling ?? 1;
  const ease = profile.ease ?? RAMP_EASE;
  const mask = new Uint8Array(rows * cols);
  const bandTop = 0;
  const band = rows;
  for (let row = bandTop; row < rows; row++) {
    const t = (row - bandTop) / Math.max(1, band - 1);
    const bayerRow = BAYER[row % 16]!;
    for (let col = 0; col < cols; col++) {
      const level =
        floor +
        (ceiling - floor) * Math.pow(t, ease) +
        (waterline(col) - 0.5) * WOBBLE_AMP * (1 - t);
      const threshold =
        (bayerRow[col % 16]! +
          (hash2(col, row) - 0.5) * THRESHOLD_JITTER) /
        BAYER_MAX;
      const solid = level >= SOLID_LEVEL;
      const ink = solid || level > threshold;
      const nearThreshold =
        !solid && Math.abs(level - threshold) < TWINKLE_TOL;
      mask[row * cols + col] = ink
        ? nearThreshold
          ? 170
          : 255
        : nearThreshold
          ? 85
          : 0;
    }
  }
  return mask;
}

