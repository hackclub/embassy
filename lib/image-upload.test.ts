import { describe, expect, it } from "bun:test";
import sharp from "sharp";
import * as uploads from "./image-upload";

function request(chunks: Uint8Array[], headers: Record<string, string> = {}) {
  return new Request("https://example.test/api/uploads", {
    method: "POST", headers,
    body: new ReadableStream({ start(c) { for (const chunk of chunks) c.enqueue(chunk); c.close(); } }),
    duplex: "half",
  } as RequestInit);
}

describe("bounded image upload", () => {
  it("rejects a chunked body over the byte limit, regardless of declared size", async () => {
    await expect(uploads.readImageBody(request([new Uint8Array(uploads.MAX_IMAGE_BYTES), new Uint8Array(1)], { "content-length": "1" }))).rejects.toThrow("IMAGE_TOO_LARGE");
  });
  it("rejects an oversized declaration without reading the stream", async () => {
    const r = request([], { "content-length": String(uploads.MAX_IMAGE_BYTES + 1) });
    await expect(uploads.readImageBody(r)).rejects.toThrow("IMAGE_TOO_LARGE");
    expect(r.bodyUsed).toBe(false);
  });
  it("reads tiny chunks exactly without retaining each chunk", async () => {
    const body = await uploads.readImageBody(request([new Uint8Array(0), ...Array.from({ length: 1000 }, () => new Uint8Array([42]))]));
    expect(body.length).toBe(1000);
    expect(body.every((byte) => byte === 42)).toBe(true);
  });
  it("rejects empty input", async () => {
    await expect(uploads.readImageBody(request([]))).rejects.toThrow("INVALID_IMAGE");
  });
  it("reencodes actual raster bytes to WebP and strips metadata and trailing content", async () => {
    const png = await sharp({ create: { width: 20, height: 10, channels: 3, background: "red" } }).withMetadata().png().toBuffer();
    const output = await uploads.normalizeImage(Buffer.concat([png, Buffer.from("<script>bad()</script>")]));
    const metadata = await sharp(output).metadata();
    expect(metadata.format).toBe("webp");
    expect(metadata.width).toBe(20);
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
    expect(output.includes(Buffer.from("<script>"))).toBe(false);
  });
  it("rejects SVG, disguised text, and corrupt image signatures", async () => {
    for (const body of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'), Buffer.from("not a png"), Buffer.from([137,80,78,71,13,10,26,10])]) {
      await expect(uploads.normalizeImage(body)).rejects.toThrow("INVALID_IMAGE");
    }
  });
  it("rejects raster decompression bombs above 20 megapixels", async () => {
    const png = await sharp({ create: { width: 5000, height: 4001, channels: 3, background: "red" } }).png().toBuffer();
    await expect(uploads.normalizeImage(png)).rejects.toThrow("INVALID_IMAGE");
  });
});
