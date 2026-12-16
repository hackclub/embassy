export type UnifiedFraudReview = {
  outcome: string | null;
  trustScore: number | null;
  note: string | null;
  creditedHours: number | null;
  claimedHours: number | null;
};

export type UnifiedThesisJustification = {
  hoursJustification?: string | null;
  duplicateJustification?: string | null;
  ageJustification?: string | null;
  lapseLinks?: string | null;
  fraudReview?: UnifiedFraudReview | null;
};

function filled(value: string | null | undefined): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function roundedHours(hours: number): string {
  return String(Math.round(hours * 100) / 100);
}

export function lapseLinkList(raw: string | null | undefined): string[] {
  if (!filled(raw)) return [];
  const links = raw.split(/[\s,]+/).filter((link) => /^https?:\/\//i.test(link));
  return [...new Set(links)];
}

export function formatFraudReview(fraud: UnifiedFraudReview | null | undefined): string | null {
  if (!fraud) return null;
  const lines: string[] = [];
  if (filled(fraud.outcome)) lines.push(`Outcome: ${fraud.outcome.trim()}.`);
  if (fraud.trustScore != null && Number.isFinite(fraud.trustScore)) {
    lines.push(`Trust score: ${roundedHours(fraud.trustScore)}/10.`);
  }
  if (fraud.creditedHours != null && fraud.claimedHours != null) {
    lines.push(
      `Hours credited after the fraud review: ${roundedHours(fraud.creditedHours)} of ` +
        `${roundedHours(fraud.claimedHours)} claimed.`,
    );
  }
  if (filled(fraud.note)) lines.push(`Note: ${fraud.note.trim()}`);
  return lines.length > 0 ? lines.join("\n") : null;
}
