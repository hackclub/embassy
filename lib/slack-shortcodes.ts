export const emojiShortcodePattern = /:([a-z0-9_+-]+):/gi;

export function emojiShortcodesInText(text: string): string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(emojiShortcodePattern)) {
    const name = match[1];
    if (name) names.add(name.toLowerCase());
  }
  return [...names];
}
