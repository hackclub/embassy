import { createHmac } from "node:crypto";
import { expect, test } from "bun:test";
import { signThesisBody, timestampedFetch } from "./thesis";

const secret = "thesis-ingest-secret";

test("the signature is the hex hmac of timestamp.body", () => {
  const expected = createHmac("sha256", secret)
    .update('1790000000.{"a":1}')
    .digest("hex");
  expect(signThesisBody(secret, 1790000000, '{"a":1}')).toBe(expected);
  expect(expected).toMatch(/^[0-9a-f]{64}$/);
});

test("every request is re-signed with a fresh timestamp", async () => {
  const seen: Headers[] = [];
  let clock = 1790000000;
  const signing = timestampedFetch(
    secret,
    async (_input, init) => {
      seen.push(new Headers(init?.headers));
      return new Response("{}");
    },
    () => clock++,
  );
  const body = JSON.stringify({ external_id: "sub_1" });
  for (let attempt = 0; attempt < 2; attempt++) {
    await signing("https://thesis.example.test/api/ingest/p/withdraw", {
      method: "POST",
      body,
      headers: { "x-ari-signature": "body-only-signature" },
    });
  }
  for (const [index, headers] of seen.entries()) {
    const timestamp = 1790000000 + index;
    expect(headers.get("x-ari-timestamp")).toBe(String(timestamp));
    expect(headers.get("x-ari-signature")).toBe(
      signThesisBody(secret, timestamp, body),
    );
  }
  expect(seen[0]!.get("x-ari-signature")).not.toBe(
    seen[1]!.get("x-ari-signature"),
  );
});

test("a bearer status read is left untouched", async () => {
  let headers = new Headers();
  const signing = timestampedFetch(secret, async (_input, init) => {
    headers = new Headers(init?.headers);
    return new Response("{}");
  });
  await signing("https://thesis.example.test/api/ingest/p/status?id=1", {
    headers: { authorization: `Bearer ${secret}` },
  });
  expect(headers.get("authorization")).toBe(`Bearer ${secret}`);
  expect(headers.has("x-ari-timestamp")).toBe(false);
});
