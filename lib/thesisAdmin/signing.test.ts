import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  canonicalQuery as contractCanonicalQuery,
  signingMessage as contractMessage,
} from "../../tests/contracts/validate.mjs";
import {
  canonicalQuery,
  parseSecrets,
  signRequest,
  signingMessage,
  type SigningInput,
} from "./signing";

interface Vector {
  name: string;
  request: {
    timestamp: number;
    nonce: string;
    method: string;
    path: string;
    query?: string;
    keyId: string;
    actor: string;
    actorSlackId?: string;
    role: SigningInput["role"];
    pii: boolean;
    idempotencyKey?: string;
    body?: string;
  };
  expected_message: string;
  expected_signature: string;
}

const fixture = JSON.parse(
  readFileSync(
    join(
      import.meta.dir,
      "../../tests/contracts/fixtures/signing/admin-api-v1.json",
    ),
    "utf8",
  ),
) as { secret: string; vectors: Vector[] };

function toInput(request: Vector["request"]): SigningInput {
  return {
    timestamp: String(request.timestamp),
    nonce: request.nonce,
    method: request.method,
    path: request.path,
    rawQuery: request.query ?? "",
    keyId: request.keyId,
    actor: request.actor,
    actorSlackId: request.actorSlackId ?? "",
    role: request.role,
    pii: request.pii,
    idempotencyKey: request.idempotencyKey ?? "",
    body: new TextEncoder().encode(request.body ?? ""),
  };
}

describe("signing vectors", () => {
  for (const vector of fixture.vectors) {
    test(vector.name, () => {
      const input = toInput(vector.request);
      expect(signingMessage(input)).toBe(vector.expected_message);
      expect(signRequest(fixture.secret, input)).toBe(
        vector.expected_signature,
      );
    });
  }
});

describe("canonical query", () => {
  const cases: [string, string][] = [
    ["", ""],
    ["&&", ""],
    ["b=2&a=1", "a=1&b=2"],
    ["flag", "flag="],
    ["a=1&a=0", "a=0&a=1"],
    ["q=a+b", "q=a%2Bb"],
    ["q=ada%20l", "q=ada%20l"],
    ["z=%ZZ", "z=%25ZZ"],
    ["name=caf%C3%A9", "name=caf%C3%A9"],
    ["a=%7E~-._", "a=~~-._"],
    ["a=b=c", "a=b%3Dc"],
  ];
  for (const [raw, expected] of cases) {
    test(JSON.stringify(raw), () => {
      expect(canonicalQuery(raw)).toBe(expected);
      expect(canonicalQuery(raw)).toBe(contractCanonicalQuery(raw));
    });
  }

  test("matches the contract implementation for every vector message", () => {
    for (const vector of fixture.vectors) {
      expect(contractMessage(vector.request)).toBe(
        signingMessage(toInput(vector.request)),
      );
    }
  });
});

describe("parseSecrets", () => {
  test("parses pairs and ignores junk", () => {
    const secrets = parseSecrets("k1:abc, k2:de:f ,bad, :nokey,k 3:x");
    expect([...secrets.entries()]).toEqual([
      ["k1", "abc"],
      ["k2", "de:f"],
    ]);
  });

  test("blank disables", () => {
    expect(parseSecrets("").size).toBe(0);
    expect(parseSecrets(undefined).size).toBe(0);
  });
});
