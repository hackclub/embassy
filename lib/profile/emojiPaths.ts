export function emojiPicturePath(name: string, still = false): string {
  return `/u/emojiPictures/${encodeURIComponent(name)}${still ? '?still=1' : ''}`;
}
