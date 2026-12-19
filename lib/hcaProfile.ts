import { splitStreetAddress } from "@/lib/split-street-address";

export const hcaContactFieldNames = [
  "addressLine1",
  "addressLine2",
  "addressCity",
  "addressState",
  "addressPostal",
  "addressCountry",
  "phoneNumber",
] as const;

export type HcaContactField = (typeof hcaContactFieldNames)[number];
export type HcaContactFields = Partial<Record<HcaContactField, string>>;

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

// only claims that carry a value come back, so callers never overwrite with nothing
export function mapHcaContactClaims(profile: unknown): HcaContactFields {
  const claims = asRecord(profile) ?? {};
  const identity = asRecord(claims.identity);
  const address = asRecord(claims.address);
  const addresses = identity?.addresses;
  const primaryAddress = Array.isArray(addresses)
    ? ((addresses.find((entry) => asRecord(entry)?.primary === true) ??
        addresses[0]) as Record<string, unknown> | undefined)
    : undefined;

  const fields: HcaContactFields = {};
  const take = (key: HcaContactField, value: unknown) => {
    const text = nonEmptyString(value);
    if (text) fields[key] = text;
  };

  const streetParts = splitStreetAddress(
    nonEmptyString(address?.street_address) ??
      nonEmptyString(primaryAddress?.line_1),
    nonEmptyString(address?.extended_address) ??
      nonEmptyString(primaryAddress?.line_2),
  );
  take("addressLine1", streetParts.line1);
  take("addressLine2", streetParts.line2);
  take("addressCity", address?.locality ?? primaryAddress?.city);
  take("addressState", address?.region ?? primaryAddress?.state);
  take("addressPostal", address?.postal_code ?? primaryAddress?.postal_code);
  take("addressCountry", address?.country ?? primaryAddress?.country);
  take(
    "phoneNumber",
    claims.phone_number ?? identity?.phone_number ?? identity?.phone,
  );
  return fields;
}

export function hasHcaAddress(fields: HcaContactFields): boolean {
  return Boolean(
    fields.addressLine1 ||
    fields.addressLine2 ||
    fields.addressCity ||
    fields.addressState ||
    fields.addressPostal ||
    fields.addressCountry,
  );
}
