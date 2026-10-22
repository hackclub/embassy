const dateLabel = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

export function logDateLabel(iso: string): string {
  return dateLabel.format(new Date(iso));
}

export function timeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  return `${Math.floor(days / 30)}mo`;
}

export function fmtCount(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);
}

export function displayLogTitle(title: string): { title: string; auto: boolean } {
  const t = title.trim();
  if (/^Devlog(\s*[·\u2014\u2013\u2012-]?\s*\d{1,2}\s*[A-Za-z]{3,9}\.?\s*\d{4})?$/i.test(t)) {
    return { title: "Devlog", auto: true };
  }
  return { title: t, auto: false };
}

export function cleanLogTitle(title: string): string {
  return title.replace(/^Devlog\s*[\u2014\u2013\u2012]\s*/i, "Devlog ");
}

export function previewLog(
  content: string,
  n = 30,
): { text: string; truncated: boolean } {
  const plain = content
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/[#*_>`~[\]()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = plain.split(" ");
  if (words.length <= n) return { text: plain, truncated: false };
  return { text: words.slice(0, n).join(" "), truncated: true };
}

export type JournalImage = { url: string; alt: string };

export function journalImages(
  content: string,
  imageUrls: string[] = [],
): JournalImage[] {
  const images: JournalImage[] = [];
  const pattern = /!\[([^\]]*)]\(\s*(<[^>]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;

  for (const match of content.matchAll(pattern)) {
    images.push({
      url: (match[2] ?? "").replace(/^<|>$/g, ""),
      alt: match[1] || "Journal image",
    });
  }
  for (const url of imageUrls) images.push({ url, alt: "Journal image" });

  const seen = new Set<string>();
  return images.filter(({ url }) => {
    if (!/^(https?:\/\/|\/)/i.test(url) || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}
