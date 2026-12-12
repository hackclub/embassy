import { describe, expect, test } from "bun:test";
import { validate } from "../../tests/contracts/validate.mjs";
import "../../tests/thesisAdminKit";

process.env.PII_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

const { encryptPII } = await import("@/lib/encryption");
const { personSelect, serializePeople, serializePerson } =
  await import("./person");
const { stampAmount, parseStampAmount, stampsToCents } =
  await import("./currency");

const row = {
  id: "user_1",
  slackId: "U0NAMED01",
  name: "Ada Lovelace Real",
  displayName: "Countess",
  email: "ada@example.com",
  firstName: null,
  lastName: null,
  phoneNumber: await encryptPII("+15550100"),
  birthdate: new Date("2010-06-15T00:00:00Z"),
  addressLine1: await encryptPII("1 Analytical St"),
  addressLine2: null,
  addressCity: await encryptPII("London"),
  addressState: null,
  addressPostal: await encryptPII("N1"),
  addressCountry: await encryptPII("GB"),
};

describe("person serializer", () => {
  test("never carries the real name, preferred name or email without pii", async () => {
    const person = await serializePerson(row, { pii: false });
    expect(person).toEqual({
      id: "user_1",
      slack_id: "U0NAMED01",
      display_name: "ada",
      avatar_url: "https://avatars.test/U0NAMED01",
    });
    const text = JSON.stringify(person);
    for (const secret of [
      "Ada Lovelace Real",
      "Countess",
      "ada@example.com",
      "+15550100",
      "Analytical",
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(validate("admin-api-v1#/$defs/person", person)).toEqual([]);
  });

  test("falls back to a neutral label, never the real name or email", async () => {
    const [person] = await serializePeople(
      [
        { ...row, slackId: "U0QUIET01" },
        { id: "u2", slackId: null },
      ],
      { pii: false },
    );
    expect(person?.display_name).toBe("Hack Clubber");
    expect(JSON.stringify(person)).not.toContain("Ada");
    const noSlack = (
      await serializePeople([{ id: "u2", slackId: null }], { pii: false })
    )[0];
    expect(noSlack).toMatchObject({
      display_name: "Hack Clubber",
      slack_id: null,
      avatar_url: null,
    });
  });

  test("pii appears only when asked, with age instead of birthday", async () => {
    const person = await serializePerson(row, {
      pii: true,
      now: new Date("2026-12-12T00:00:00Z"),
    });
    expect(person.display_name).toBe("ada");
    expect(person.pii).toEqual({
      name: "Ada Lovelace Real",
      preferred_name: "Countess",
      email: "ada@example.com",
      phone: "+15550100",
      age_years: 16,
      address: {
        line1: "1 Analytical St",
        line2: null,
        city: "London",
        state: null,
        postal_code: "N1",
        country: "GB",
      },
    });
    expect(JSON.stringify(person)).not.toContain("2010");
    expect(validate("admin-api-v1#/$defs/person", person)).toEqual([]);
  });

  test("the select builder omits every personal column unless pii is on", () => {
    expect(Object.keys(personSelect(false)).sort()).toEqual(["id", "slackId"]);
    const withPii = personSelect(true);
    for (const column of [
      "name",
      "displayName",
      "email",
      "phoneNumber",
      "birthdate",
      "addressLine1",
    ]) {
      expect(column in withPii).toBe(true);
    }
  });
});

describe("currency", () => {
  test("stamps are whole numbers on the wire", () => {
    expect(stampAmount(12)).toEqual({ amount: "12", unit: "stamps" });
    expect(() => stampAmount(1.5)).toThrow();
    expect(stampsToCents(10)).toBe(450);
    expect(parseStampAmount("-5")).toBe(-5);
    expect(() => parseStampAmount("5.00")).toThrow();
    expect(() => parseStampAmount(5)).toThrow();
  });
});
