import type { PassportData } from "./passportData";

const lineLength = 44;
const weights = [7, 3, 1];

function charValue(char: string): number {
  if (char >= "0" && char <= "9") return char.charCodeAt(0) - 48;
  if (char >= "A" && char <= "Z") return char.charCodeAt(0) - 55;
  return 0;
}

export function checkDigit(field: string): string {
  let total = 0;
  for (let index = 0; index < field.length; index += 1) {
    total += charValue(field[index] ?? "<") * (weights[index % 3] ?? 1);
  }
  return String(total % 10);
}

export function fitField(value: string, length: number): string {
  return value.slice(0, length).padEnd(length, "<");
}

function sanitize(value: string | null): string {
  return (value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "<");
}

function mrzDate(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return "<<<<<<";
  const year = String(date.getUTCFullYear() % 100).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

export function buildMrz(data: PassportData): [string, string] {
  const lineOne = fitField(
    `${fitField(data.type, 1)}<${fitField(sanitize(data.code), 3)}${sanitize(data.username)}`,
    lineLength,
  );

  const documentNumber = fitField(sanitize(data.slackId), 9);
  const birth = mrzDate(data.dateOfBirth);
  const expiry = mrzDate(data.dateOfExpiry);
  const documentPart = `${documentNumber}${checkDigit(documentNumber)}`;
  const birthPart = `${birth}${checkDigit(birth)}`;
  const expiryPart = `${expiry}${checkDigit(expiry)}`;
  const composite = checkDigit(`${documentPart}${birthPart}${expiryPart}`);
  const body = `${documentPart}${fitField(sanitize(data.code), 3)}${birthPart}<${expiryPart}`;
  const lineTwo = `${body.padEnd(lineLength - 1, "<")}${composite}`;

  return [lineOne, lineTwo];
}
