export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

export async function shareOrCopy(url: string, title?: string): Promise<ShareOutcome> {
  // desktop share sheets are clumsier than a copied link
  if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ url, title });
      return "shared";
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}
