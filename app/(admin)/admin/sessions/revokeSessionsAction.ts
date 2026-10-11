const ALLOWED_EMAIL = "cloudglides@proton.me";

const CONFIRMATION = "i am sure about this action";

export type RevokeSessionsResult =
  | { ok: true; epoch: number; at: string }
  | { error: string };

function normalise(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isConfirmationPhrase(text: string): boolean {
  return normalise(text) === CONFIRMATION;
}

export function isAllowedOperator(email: string | null | undefined): boolean {
  return (email ?? "").trim().toLowerCase() === ALLOWED_EMAIL;
}