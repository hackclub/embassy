// canvas pixels packed as abgr, so a whole frame can be written in one go
const pack = (red: number, green: number, blue: number) =>
  ((255 << 24) | (blue << 16) | (green << 8) | red) >>> 0;

const outline = pack(20, 22, 28);
const steel = {
  light: pack(242, 245, 250),
  base: pack(169, 178, 195),
  dark: pack(102, 112, 133),
};
const gold = {
  light: pack(255, 229, 138),
  base: pack(232, 185, 58),
  dark: pack(168, 118, 28),
};

export const linkGap = 9;
export const lockWidth = 21;
export const lockHeight = 25;

export type Pose = { x: number; y: number; angle: number };
export type LinkPose = Pose & { faceOn: boolean };
export type Grid = { width: number; height: number; colors: Uint32Array };

export function makeGrid(width: number, height: number): Grid {
  return { width, height, colors: new Uint32Array(width * height) };
}

function linkColor(faceOn: boolean, along: number, across: number, lit: number): number {
  if (faceOn) {
    // distance from the centre line of a stretched ring
    const beyond = Math.max(0, Math.abs(along) - 3.5);
    if (Math.abs(Math.hypot(beyond, across) - 3) > 1) return 0;
  } else if (Math.abs(along) > 6 || Math.abs(across) > 1.1) {
    return 0;
  }
  const height = faceOn ? lit : lit * 3;
  return height < -2 ? steel.light : height > 2 ? steel.dark : steel.base;
}

function lockColor(x: number, y: number): number {
  if (x < 0 || y < 0 || x >= lockWidth || y >= lockHeight) return 0;
  const middle = (lockWidth - 1) / 2;
  const bodyTop = 10;
  if (y < bodyTop) {
    const fromMiddle = x - middle;
    if (Math.abs(Math.hypot(fromMiddle, Math.min(0, y - 7)) - 5.5) > 1.4) return 0;
    return fromMiddle < -4 ? steel.light : fromMiddle > 4 ? steel.dark : steel.base;
  }
  const row = y - bodyTop;
  const lastRow = lockHeight - bodyTop - 1;
  if (Math.min(x, lockWidth - 1 - x) + Math.min(row, lastRow - row) < 2) return 0;
  if (Math.hypot(x - middle, row - 5) <= 2.3) return outline;
  if (Math.abs(x - middle) <= 1 && row >= 6 && row <= 10) return outline;
  if (row <= 1 || x <= 1) return gold.light;
  if (row >= lastRow - 1 || x >= lockWidth - 2) return gold.dark;
  // a checkerboard step between the two tones, like old 16 colour games
  return row >= lastRow - 4 && (x + row) % 2 === 0 ? gold.dark : gold.base;
}

function eachPixel(
  grid: Grid,
  pose: Pose,
  radius: number,
  visit: (index: number, along: number, across: number) => void,
) {
  const cos = Math.cos(pose.angle);
  const sin = Math.sin(pose.angle);
  const right = Math.min(grid.width - 1, Math.ceil(pose.x + radius));
  const bottom = Math.min(grid.height - 1, Math.ceil(pose.y + radius));
  for (let y = Math.max(0, Math.floor(pose.y - radius)); y <= bottom; y++) {
    for (let x = Math.max(0, Math.floor(pose.x - radius)); x <= right; x++) {
      const fromX = x + 0.5 - pose.x;
      const fromY = y + 0.5 - pose.y;
      visit(y * grid.width + x, fromX * cos + fromY * sin, fromY * cos - fromX * sin);
    }
  }
}

export function stampLink(layer: Grid, link: LinkPose) {
  // the light comes from the top left whichever way the link hangs
  const side = Math.cos(link.angle) * 0.87 - Math.sin(link.angle) * 0.5 >= 0 ? 1 : -1;
  eachPixel(layer, link, 9, (index, along, across) => {
    const color = linkColor(link.faceOn, along, across, across * side);
    if (color) layer.colors[index] = color;
  });
}

export function stampLock(layer: Grid, pose: Pose) {
  eachPixel(layer, pose, 18, (index, along, across) => {
    const color = lockColor(
      Math.floor(along + lockWidth / 2),
      Math.floor(across + lockHeight / 2),
    );
    if (color) layer.colors[index] = color;
  });
}

// puts a layer on the picture with a dark line around it
export function mergeLayer(target: Uint32Array, layer: Grid, corners = false) {
  const { width, height, colors } = layer;
  for (let index = 0; index < colors.length; index++) {
    if (!colors[index]) continue;
    const x = index % width;
    const y = (index - x) / width;
    for (let stepY = -1; stepY <= 1; stepY++) {
      for (let stepX = -1; stepX <= 1; stepX++) {
        if (stepX && stepY && !corners) continue;
        if (x + stepX < 0 || x + stepX >= width || y + stepY < 0 || y + stepY >= height) continue;
        const next = index + stepY * width + stepX;
        if (!colors[next]) target[next] = outline;
      }
    }
  }
  for (let index = 0; index < colors.length; index++) {
    const color = colors[index];
    if (color) target[index] = color;
  }
}
