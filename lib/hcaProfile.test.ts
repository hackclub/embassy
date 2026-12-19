import { describe, expect, it } from "bun:test";
import { hasHcaAddress, mapHcaContactClaims } from "./hcaProfile";

describe("mapHcaContactClaims", () => {
  it("reads the oidc address and phone claims", () => {
    expect(
      mapHcaContactClaims({
        address: {
          street_address: "1 Main St",
          extended_address: "Apt 2",
          locality: "Springfield",
          region: "IL",
          postal_code: "62701",
          country: "US",
        },
        phone_number: "+15551234567",
      }),
    ).toEqual({
      addressLine1: "1 Main St",
      addressLine2: "Apt 2",
      addressCity: "Springfield",
      addressState: "IL",
      addressPostal: "62701",
      addressCountry: "US",
      phoneNumber: "+15551234567",
    });
  });

  it("falls back to the primary identity address", () => {
    const fields = mapHcaContactClaims({
      identity: {
        addresses: [
          { line_1: "9 Side Rd", city: "Other", country: "CA" },
          {
            primary: true,
            line_1: "2 Elm St",
            city: "Leeds",
            postal_code: "LS1",
            country: "GB",
          },
        ],
        phone_number: "123",
      },
    });
    expect(fields.addressLine1).toBe("2 Elm St");
    expect(fields.addressCity).toBe("Leeds");
    expect(fields.addressCountry).toBe("GB");
    expect(fields.phoneNumber).toBe("123");
  });

  it("uses the first identity address when none is primary", () => {
    const fields = mapHcaContactClaims({
      identity: { addresses: [{ line_1: "7 First St", country: "NZ" }] },
    });
    expect(fields.addressLine1).toBe("7 First St");
  });

  it("leaves out empty and non-string values", () => {
    const fields = mapHcaContactClaims({
      address: { street_address: "", locality: 5, country: "US" },
    });
    expect(fields).toEqual({ addressCountry: "US" });
  });

  it("returns nothing for an empty or invalid profile", () => {
    expect(mapHcaContactClaims({})).toEqual({});
    expect(mapHcaContactClaims(null)).toEqual({});
  });
});

describe("hasHcaAddress", () => {
  it("ignores the phone number", () => {
    expect(hasHcaAddress({ phoneNumber: "123" })).toBe(false);
    expect(hasHcaAddress({ addressCity: "Leeds" })).toBe(true);
  });
});
