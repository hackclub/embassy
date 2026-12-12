import type { Prisma } from "@/generated/prisma/client";
import { decryptPIIFields } from "@/lib/encryption";
import { slackAvatarUrl } from "@/lib/slack-avatar";
import { slackNamesFor, viewerName } from "@/lib/viewerNames";

export const neutralName = "Hack Clubber";

export interface PersonPii {
  name: string | null;
  preferred_name: string | null;
  email: string | null;
  phone: string | null;
  age_years: number | null;
  address: {
    line1: string | null;
    line2: string | null;
    city: string | null;
    state: string | null;
    postal_code: string | null;
    country: string | null;
  } | null;
}

export interface Person {
  id: string;
  slack_id: string | null;
  display_name: string;
  avatar_url: string | null;
  pii?: PersonPii;
}

export interface PersonRow {
  id: string;
  slackId: string | null;
  name?: string | null;
  displayName?: string | null;
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  phoneNumber?: string | null;
  birthdate?: Date | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  addressCity?: string | null;
  addressState?: string | null;
  addressPostal?: string | null;
  addressCountry?: string | null;
}

const publicSelect = { id: true, slackId: true } satisfies Prisma.UserSelect;

const piiSelect = {
  ...publicSelect,
  name: true,
  displayName: true,
  email: true,
  firstName: true,
  lastName: true,
  phoneNumber: true,
  birthdate: true,
  addressLine1: true,
  addressLine2: true,
  addressCity: true,
  addressState: true,
  addressPostal: true,
  addressCountry: true,
} satisfies Prisma.UserSelect;

// personal columns are not even selected without pii
export function personSelect(pii: boolean) {
  return pii ? piiSelect : publicSelect;
}

function ageYears(
  birthdate: Date | null | undefined,
  now: Date,
): number | null {
  if (!birthdate) return null;
  let years = now.getUTCFullYear() - birthdate.getUTCFullYear();
  const birthdayPassed =
    now.getUTCMonth() > birthdate.getUTCMonth() ||
    (now.getUTCMonth() === birthdate.getUTCMonth() &&
      now.getUTCDate() >= birthdate.getUTCDate());
  if (!birthdayPassed) years -= 1;
  return years >= 0 ? years : null;
}

async function buildPii(row: PersonRow, now: Date): Promise<PersonPii> {
  const plain = await decryptPIIFields(
    {
      firstName: row.firstName,
      lastName: row.lastName,
      phoneNumber: row.phoneNumber,
      addressLine1: row.addressLine1,
      addressLine2: row.addressLine2,
      addressCity: row.addressCity,
      addressState: row.addressState,
      addressPostal: row.addressPostal,
      addressCountry: row.addressCountry,
    },
    [
      "firstName",
      "lastName",
      "phoneNumber",
      "addressLine1",
      "addressLine2",
      "addressCity",
      "addressState",
      "addressPostal",
      "addressCountry",
    ] as const,
  );
  const joinedName = [plain.firstName, plain.lastName]
    .filter(Boolean)
    .join(" ");
  const hasAddress = Boolean(
    plain.addressLine1 || plain.addressCity || plain.addressCountry,
  );
  return {
    name: row.name ?? (joinedName || null),
    preferred_name: row.displayName ?? null,
    email: row.email ?? null,
    phone: plain.phoneNumber ?? null,
    age_years: ageYears(row.birthdate, now),
    address: hasAddress
      ? {
          line1: plain.addressLine1 ?? null,
          line2: plain.addressLine2 ?? null,
          city: plain.addressCity ?? null,
          state: plain.addressState ?? null,
          postal_code: plain.addressPostal ?? null,
          country: plain.addressCountry ?? null,
        }
      : null,
  };
}

export async function serializePeople(
  rows: readonly PersonRow[],
  options: { pii: boolean; now?: Date },
): Promise<Person[]> {
  const slackNames = await slackNamesFor(rows.map((row) => row.slackId));
  const now = options.now ?? new Date();
  return Promise.all(
    rows.map(async (row) => {
      const person: Person = {
        id: row.id,
        slack_id: row.slackId,
        // the slack display name only, never User.name or User.displayName
        display_name: viewerName(
          { slackId: row.slackId },
          slackNames,
          false,
          neutralName,
        ),
        avatar_url: slackAvatarUrl(row.slackId),
      };
      if (options.pii) person.pii = await buildPii(row, now);
      return person;
    }),
  );
}

export async function serializePerson(
  row: PersonRow,
  options: { pii: boolean; now?: Date },
): Promise<Person> {
  const [person] = await serializePeople([row], options);
  if (!person) throw new Error("person serializer returned nothing");
  return person;
}
