export const guideCookie = "pilotGuide";

export type GuideMemory = "hidden";

export function readGuideMemory(value: string | undefined): GuideMemory | null {
  return value === "hidden" ? value : null;
}

export function rememberGuide(memory: GuideMemory) {
  document.cookie = `${guideCookie}=${memory}; path=/; max-age=31536000; samesite=lax`;
}
