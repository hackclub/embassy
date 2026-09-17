import { expect, it } from "bun:test";
import { POST } from "./route";

it("retires presigned upload minting without reading a body or contacting storage", async () => {
  const response = await POST();
  expect(response.status).toBe(410);
  expect(await response.json()).not.toHaveProperty("uploadUrl");
});
