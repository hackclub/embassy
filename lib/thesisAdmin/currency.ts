import { invalid } from "./errors";
import { fields, type Field } from "./validation";

export const centsPerStamp = 45;

export interface CurrencyAmount {
  amount: string;
  unit: "stamps";
}

export function stampAmount(stamps: number): CurrencyAmount {
  if (!Number.isInteger(stamps)) throw new Error("stamps are whole numbers");
  return { amount: String(stamps), unit: "stamps" };
}

export function stampsToCents(stamps: number): number {
  return stamps * centsPerStamp;
}

export function parseStampAmount(value: unknown, name = "amount"): number {
  if (typeof value !== "string" || !/^-?\d{1,12}$/.test(value)) {
    throw invalid(
      `${name} must be a whole number of stamps as a string.`,
      name,
    );
  }
  return Number(value);
}

export function stampField(): Field<number> {
  return { optional: false, parse: parseStampAmount };
}

export const centsField = (options: { min?: number; max?: number } = {}) =>
  fields.integer(options);
