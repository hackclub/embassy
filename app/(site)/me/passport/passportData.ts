export type PassportData = {
  type: string;
  code: string;
  slackId: string | null;
  username: string | null;
  nationality: string;
  dateOfBirth: Date | null;
  dateOfIssue: Date;
  dateOfExpiry: Date | null;
  issuingOffice: string;
  authority: string;
  photoUrl: string | null;
};

export const farFutureExpiry = new Date(Date.UTC(9999, 2, 14));

const monthNames = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];

export function formatPassportDate(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return "--";
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = monthNames[date.getUTCMonth()];
  return `${day} ${month} ${date.getUTCFullYear()}`;
}
