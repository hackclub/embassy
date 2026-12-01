export function getPixelIndices(count: number = 30): number[] {
  const pixelIndices = Array.from({ length: count }, (_, i) => i);
  for (let i = pixelIndices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pixelIndices[i]!; pixelIndices[i] = pixelIndices[j]!; pixelIndices[j] = tmp;
  }
  return pixelIndices;
}
