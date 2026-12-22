import type { Banner } from './banners';

export type BannerFrame = {
  width: number;
  height: number;
  seed: number;
};

// fills one brightness from 0 to 1 per pixel
type Pattern = (frame: BannerFrame, values: Float32Array) => void;

const seconds = 0;
const pointerX = 0;
const pointerY = 0;

export function seedFrom(text: string): number {
  let seed = 2166136261;
  for (const character of text) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
  return seed >>> 0;
}

// a fixed number from 0 to 1 for an index under a seed
function chance(seed: number, index: number): number {
  let mixed = Math.imul(seed ^ index, 2654435761);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 2246822519);
  return ((mixed ^ (mixed >>> 13)) >>> 0) / 4294967296;
}

const turn = Math.PI * 2;

const contours: Pattern = ({ width, height, seed }, values) => {
  const phase = (index: number) => chance(seed, index) * turn;
  // mostly a steady climb, so the lines stay about evenly spaced while they wander
  const band = (x: number, y: number) =>
    Math.floor(
      y / 9 +
        1.1 * Math.sin(x / 31 + phase(1)) +
        0.7 * Math.sin((x + y * 2) / 47 + phase(2)) +
        0.4 * Math.sin((x - y) / 17 + phase(3))
    );
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const here = band(x, y);
      const line = here !== band(x + 1, y) || here !== band(x, y + 1);
      values[y * width + x] = line ? 0.75 : 0.5;
    }
  }
};

const sunset: Pattern = ({ width, height, seed }, values) => {
  const horizon = Math.round(height * 0.72);
  const radius = height * 0.36;
  const sunX = width * (0.62 + chance(seed, 1) * 0.2) + pointerX * 5;
  const sunY = horizon - radius * 0.35 + Math.sin(seconds * 0.12) * 1.5;
  const phase = chance(seed, 2) * turn;
  for (let x = 0; x < width; x++) {
    const ridge =
      horizon - 2 - Math.abs(Math.sin(x * 0.04 + phase) * 7 + Math.sin(x * 0.11) * 3) * 0.9;
    for (let y = 0; y < height; y++) {
      const across = x - sunX;
      const down = y - sunY;
      const far = Math.sqrt(across * across + down * down);
      let value: number;
      if (y >= horizon) {
        const depth = y - horizon;
        const ripple = Math.sin(depth * 1.7 + Math.sin(x * 0.11 + seconds * 0.5) * 2.5);
        const mirrored = Math.abs(across) < radius - depth * 0.8 && Math.abs(ripple) > 0.6;
        value = mirrored ? 0.8 : 0.22 - depth * 0.01 + (ripple > 0.93 ? 0.25 : 0);
      } else if (y >= ridge && Math.abs(across) > radius * 0.7) {
        value = 0;
      } else if (far < radius) {
        const slit = down > 0 && (y + Math.floor(seconds * 1.5)) % 5 < down / 5;
        value = slit ? 0.4 : 0.98 - (down + radius) / (radius * 8);
      } else {
        value = 0.05 + (y / horizon) ** 2 * 0.62 + Math.max(0, (radius * 1.8 - far) / 130);
      }
      values[y * width + x] = value;
    }
  }
  for (let index = 0; index < 60; index++) {
    const x = Math.floor(chance(seed, index + 20) * width);
    const y = Math.floor(chance(seed, index + 90) * horizon * 0.45);
    if (Math.sin(seconds + index) > -0.6) values[y * width + x] = 1;
  }
};

const stars: Pattern = ({ width, height, seed }, values) => {
  values.fill(0.04);
  const count = Math.round((width * height) / 90);
  for (let index = 0; index < count; index++) {
    const layer = 1 + (index % 3);
    const drift = chance(seed, index) * width + seconds * layer * 0.9 - pointerX * layer * 3;
    const x = Math.floor(((drift % width) + width) % width);
    const lift = chance(seed, index + count) * height - pointerY * layer * 2;
    const y = Math.floor(((lift % height) + height) % height);
    const glow = 0.3 + layer * 0.23 + Math.sin(seconds * 0.8 + index) * 0.12;
    values[y * width + x] = glow;
    if (layer === 3 && index % 4 === 0) {
      if (x > 0) values[y * width + x - 1] = 0.55;
      if (x < width - 1) values[y * width + x + 1] = 0.55;
      if (y > 0) values[(y - 1) * width + x] = 0.55;
      if (y < height - 1) values[(y + 1) * width + x] = 0.55;
    }
  }
};

export const bannerPatterns: Record<Banner, Pattern> = {
  contours,
  sunset,
  stars
};
