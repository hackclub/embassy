// the colours with one halfway between each pair, for quieter steps
export function withHalfSteps(ramp: readonly string[]): string[] {
  return ramp.flatMap((colour, index) => {
    const next = ramp[index + 1];
    if (!next) return [colour];
    const from = parseInt(colour.slice(1), 16);
    const to = parseInt(next.slice(1), 16);
    const half = [16, 8, 0].reduce(
      (mixed, shift) => mixed | (((((from >> shift) & 255) + ((to >> shift) & 255)) >> 1) << shift),
      0
    );
    return [colour, `#${half.toString(16).padStart(6, '0')}`];
  });
}

// one little-endian rgba word per colour, dark to light
export function rampWords(ramp: readonly string[]): Uint32Array {
  return Uint32Array.from(ramp, (hex) => {
    const rgb = parseInt(hex.slice(1), 16);
    return (
      (0xff000000 | ((rgb & 0xff) << 16) | (rgb & 0xff00) | (rgb >>> 16)) >>> 0
    );
  });
}

// each brightness takes its nearest colour: flat shapes, no speckle
export function paintInto(values: Float32Array, words: Uint32Array, pixels: Uint32Array): void {
  const top = words.length - 1;
  for (let index = 0; index < values.length; index++) {
    pixels[index] = words[Math.round(Math.min(1, Math.max(0, values[index]!)) * top)]!;
  }
}
