import { invalid } from "./errors";

export interface Field<T> {
  optional: boolean;
  parse: (value: unknown, name: string) => T;
}

export type FieldShape<T extends object> = { [K in keyof T]-?: Field<T[K]> };

export function toWireName(name: string): string {
  return name.replace(/[A-Z]/g, (char) => "_" + char.toLowerCase());
}

// shape keys are camelCase; the wire name is the snake_case form
export function parseFields<T extends object>(
  shape: FieldShape<T>,
  input: Record<string, unknown>,
): T {
  const entries = Object.entries(shape) as [string, Field<unknown>][];
  const known = new Set(entries.map(([name]) => toWireName(name)));
  for (const key of Object.keys(input)) {
    if (!known.has(key)) throw invalid(`${key} is not a known field.`, key);
  }
  const out: Record<string, unknown> = {};
  for (const [name, field] of entries) {
    const wireName = toWireName(name);
    const value = input[wireName];
    if (value === undefined) {
      if (!field.optional) throw invalid(`${wireName} is required.`, wireName);
      out[name] = undefined;
      continue;
    }
    out[name] = field.parse(value, wireName);
  }
  return out as T;
}

export function parseQuery<T extends object>(
  shape: FieldShape<T>,
  params: URLSearchParams,
): T {
  const input: Record<string, unknown> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    if (values.length > 1)
      throw invalid(`${key} was sent more than once.`, key);
    input[key] = values[0];
  }
  return parseFields(shape, input);
}

function required<T>(parse: (value: unknown, name: string) => T): Field<T> {
  return { optional: false, parse };
}

export const fields = {
  string(options: { min?: number; max?: number } = {}): Field<string> {
    const { min = 1, max = 10_000 } = options;
    return required((value, name) => {
      if (
        typeof value !== "string" ||
        value.trim().length < min ||
        value.length > max
      ) {
        throw invalid(`${name} must be ${min} to ${max} characters.`, name);
      }
      return value.trim();
    });
  },
  integer(options: { min?: number; max?: number } = {}): Field<number> {
    const { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } =
      options;
    return required((value, name) => {
      const parsed =
        typeof value === "string" && /^-?\d+$/.test(value)
          ? Number(value)
          : value;
      if (
        typeof parsed !== "number" ||
        !Number.isInteger(parsed) ||
        parsed < min ||
        parsed > max
      ) {
        throw invalid(
          `${name} must be a whole number from ${min} to ${max}.`,
          name,
        );
      }
      return parsed;
    });
  },
  boolean(): Field<boolean> {
    return required((value, name) => {
      if (value === true || value === "true" || value === "1") return true;
      if (value === false || value === "false" || value === "0") return false;
      throw invalid(`${name} must be true or false.`, name);
    });
  },
  oneOf<const Choice extends string>(
    choices: readonly Choice[],
  ): Field<Choice> {
    return required((value, name) => {
      if (
        typeof value !== "string" ||
        !(choices as readonly string[]).includes(value)
      ) {
        throw invalid(`${name} must be one of: ${choices.join(", ")}.`, name);
      }
      return value as Choice;
    });
  },
  timestamp(): Field<Date> {
    return required((value, name) => {
      const parsed = typeof value === "string" ? new Date(value) : null;
      if (!parsed || Number.isNaN(parsed.getTime())) {
        throw invalid(`${name} must be an RFC 3339 time.`, name);
      }
      return parsed;
    });
  },
};

export function optional<T>(field: Field<T>): Field<T | undefined> {
  return { optional: true, parse: field.parse };
}

export function nullable<T>(field: Field<T>): Field<T | null> {
  return {
    optional: field.optional,
    parse: (value, name) => (value === null ? null : field.parse(value, name)),
  };
}
