// the sizes and dither of the skyline, apart from the canvas that paints them

export type Maker = {
  // null when only the place and the days are known
  name: string | null;
  // whether a picture goes with them, initials when src is null
  face: boolean;
  src: string | null;
  place: number;
  current: number;
  you: boolean;
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
// one art pixel in css pixels
export const ART = 2;
// your picture and the gap under it
export const PICTURE_ROOM = 36;

// never narrower than one pixel and one gap; over that the top ones stay, and you
export function fitColumns(makers: Maker[], width: number): Maker[] {
  const fit = Math.max(1, Math.floor(width / (ART * 2)));
  if (makers.length <= fit) return makers;
  const shown = makers.slice(0, fit);
  const you = makers.find((maker) => maker.you);
  if (you && !shown.includes(you)) shown[fit - 1] = you;
  return shown;
}

export type Skyline = {
  width: number;
  height: number;
  step: number;
  column: number;
  shown: Maker[];
  // in art pixels
  heights: number[];
};

// corner is what the top three take at the upper right, no column may reach into it
export function layOutSkyline(
  makers: Maker[],
  width: number,
  corner: { width: number; height: number },
): Skyline {
  const shown = fitColumns(makers, width);
  const phone = width < 600;
  const base = phone ? 204 : 236;
  const tall = base - (phone ? 96 : 84);
  const step = Math.max(
    ART * 2,
    Math.min(28, Math.floor(width / Math.max(1, shown.length) / ART) * ART),
  );
  const column = step - (step >= 16 ? 6 : step >= 10 ? 4 : 2);
  const most = Math.max(1, ...shown.map((maker) => maker.current));
  const heights = shown.map((maker) =>
    Math.max(2, Math.round(((maker.current / most) * tall) / ART)),
  );
  let height = base;
  shown.forEach((maker, i) => {
    if (i * step + column <= width - corner.width - 8) return;
    const reach = heights[i]! * ART + (maker.you ? PICTURE_ROOM : 0);
    height = Math.max(height, corner.height + reach + 10);
  });
  return {
    width,
    height: Math.ceil(height / ART) * ART,
    step,
    column,
    shown,
    heights,
  };
}

// 4x4 ordered dither, dense at the top of a column and thinning to its foot
export function inked(
  across: number,
  up: number,
  height: number,
  lit: boolean,
): boolean {
  const density = (lit ? 0.45 : 0.12) + (lit ? 0.62 : 0.86) * (up / height);
  const threshold = BAYER[((height - up) % 4) * 4 + (across % 4)]!;
  return density > (threshold + 0.5) / 16;
}
