export type ChainPixel = { x: number; y: number; color: string };

const outline = "#14161c";
const steel = { light: "#f2f5fa", base: "#a9b2c3", dark: "#667085" };
const gold = { light: "#ffe58a", base: "#e8b93a", dark: "#a8761c" };

const linkGap = 9;
const lockWidth = 21;
const lockHeight = 25;

type Shade = { light: string; base: string; dark: string };

// distance from the centre line of a stretched ring, so links stay round at any angle
function ringDistance(along: number, across: number, halfLength: number, radius: number): number {
  const beyond = Math.max(0, Math.abs(along) - halfLength);
  return Math.abs(Math.hypot(beyond, across) - radius);
}

function chainColor(along: number, across: number): string | null {
  const index = Math.round(along / linkGap);
  let color: string | null = null;
  for (const link of [index - 1, index, index + 1]) {
    const offset = along - link * linkGap;
    const faceOn = link % 2 === 0;
    const hit = faceOn
      ? ringDistance(offset, across, 3.5, 3) <= 1
      : Math.abs(offset) <= 6 && Math.abs(across) <= 1.1;
    if (!hit || (color && !faceOn)) continue;
    const lit = faceOn ? across : across * 3;
    color = lit < -2 ? steel.light : lit > 2 ? steel.dark : steel.base;
  }
  return color;
}

function lockColor(x: number, y: number): string | null {
  const bodyTop = 10;
  if (y >= bodyTop) {
    const row = y - bodyTop;
    const lastRow = lockHeight - bodyTop - 1;
    const edge = Math.min(x, lockWidth - 1 - x) + Math.min(row, lastRow - row);
    if (edge < 2) return null;
    const middle = (lockWidth - 1) / 2;
    if (Math.hypot(x - middle, row - 5) <= 2.3) return outline;
    if (Math.abs(x - middle) <= 1 && row >= 6 && row <= 10) return outline;
    return shadeBlock(x, row, lockWidth, lastRow + 1, gold);
  }
  const fromMiddle = x - (lockWidth - 1) / 2;
  const curve = Math.abs(Math.hypot(fromMiddle, Math.min(0, y - 7)) - 5.5);
  if (curve > 1.4) return null;
  return fromMiddle < -4 ? steel.light : fromMiddle > 4 ? steel.dark : steel.base;
}

function shadeBlock(x: number, y: number, width: number, height: number, shade: Shade): string {
  if (y <= 1 || x <= 1) return shade.light;
  if (y >= height - 3 || x >= width - 2) return shade.dark;
  // a checkerboard step between the two tones, like old 16 colour games
  if (y >= height - 6 && (x + y) % 2 === 0) return shade.dark;
  return shade.base;
}

export function drawChain(width: number, height: number): ChainPixel[] {
  const colors = new Map<string, string>();
  const paint = (x: number, y: number, color: string | null) => {
    if (color) colors.set(`${x},${y}`, color);
  };
  const addOutline = () => {
    for (const key of [...colors.keys()]) {
      const [x = 0, y = 0] = key.split(",").map(Number);
      for (const [nextX, nextY] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        const next = `${nextX},${nextY}`;
        if (!colors.has(next)) colors.set(next, outline);
      }
    }
  };

  const middleX = width / 2;
  const middleY = height / 2;
  const length = Math.hypot(width, height);
  for (const slope of [-1, 1]) {
    const alongX = width / length;
    const alongY = (slope * height) / length;
    const strand = new Map<string, string>();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const fromX = x + 0.5 - middleX;
        const fromY = y + 0.5 - middleY;
        const across = fromY * alongX - fromX * alongY;
        if (Math.abs(across) > 6) continue;
        const color = chainColor(fromX * alongX + fromY * alongY, across);
        if (color) strand.set(`${x},${y}`, color);
      }
    }
    for (const [key, color] of strand) colors.set(key, color);
    addOutline();
  }

  const lockLeft = Math.round(middleX - lockWidth / 2);
  const lockTop = Math.round(middleY - lockHeight / 2);
  const lock = new Set<string>();
  for (let y = 0; y < lockHeight; y++) {
    for (let x = 0; x < lockWidth; x++) {
      const color = lockColor(x, y);
      if (!color) continue;
      paint(lockLeft + x, lockTop + y, color);
      lock.add(`${lockLeft + x},${lockTop + y}`);
    }
  }
  for (const key of lock) {
    const [x = 0, y = 0] = key.split(",").map(Number);
    for (let stepX = -1; stepX <= 1; stepX++) {
      for (let stepY = -1; stepY <= 1; stepY++) {
        const next = `${x + stepX},${y + stepY}`;
        if (!lock.has(next)) colors.set(next, outline);
      }
    }
  }

  return [...colors].flatMap(([key, color]) => {
    const [x = 0, y = 0] = key.split(",").map(Number);
    return x < 0 || y < 0 || x >= width || y >= height ? [] : [{ x, y, color }];
  });
}
