import { afterEach, expect, it, spyOn } from "bun:test";
import { uploadImageFile } from "./uploadImage";
let fetchSpy: ReturnType<typeof spyOn> | undefined;
afterEach(() => fetchSpy?.mockRestore());
it("sends one bounded server upload and never performs a client PUT", async () => {
  fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ publicUrl: "https://images.test/image.webp" }));
  const file = new File(["bytes"], "photo.png", { type: "image/png" });
  expect(await uploadImageFile(file, "journals")).toBe("https://images.test/image.webp");
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  expect(fetchSpy.mock.calls[0][0]).toBe("/api/uploads");
  const options = fetchSpy.mock.calls[0][1] as RequestInit;
  expect(options.method).toBe("POST");
  expect(options.headers).toEqual({ "Content-Type": "application/octet-stream", "X-Upload-Prefix": "journals" });
  expect(options.body).toBe(file);
});
it("surfaces quota errors", async () => {
  fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ error: "Upload limit reached." }, { status: 429 }));
  await expect(uploadImageFile(new File(["x"], "x.png", { type: "image/png" }), "thumbnails")).rejects.toThrow("Upload limit reached.");
});
