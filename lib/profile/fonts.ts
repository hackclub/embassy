// the first entry is the default
export const fonts = [
  { id: 'pixel', label: 'Pixel' },
  { id: 'clean', label: 'Clean' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'serif', label: 'Serif' },
  { id: 'hand', label: 'Handwritten' },
  { id: 'mono', label: 'Mono' }
] as const;

export type FontId = (typeof fonts)[number]['id'];

export function isFont(value: unknown): value is FontId {
  return fonts.some((font) => font.id === value);
}

export function fontFrom(value: unknown): FontId {
  return isFont(value) ? value : 'pixel';
}
