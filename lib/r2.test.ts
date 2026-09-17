import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import sharp from "sharp";
import * as r2 from "./r2";

const keys = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL"] as const;
const old = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
afterEach(() => { for (const key of keys) { if (old[key] === undefined) delete process.env[key]; else process.env[key] = old[key]; } });

describe("server-only R2 image write", () => {
  it("uploads only decoded/reencoded bytes with server-selected key, type and length", async () => {
    for (const key of keys) process.env[key] = key === "R2_PUBLIC_URL" ? "https://images.test/" : "test";
    const send = spyOn(S3Client.prototype, "send").mockImplementation(async () => ({}));
    try {
      const body = await sharp({ create: { width: 3, height: 2, channels: 3, background: "blue" } }).png().toBuffer();
      const publicUrl = await r2.storeImageUpload({ userId: "user123", prefix: "journals", body });
      expect(publicUrl).toMatch(/^https:\/\/images.test\/journals\/user123\/[a-f0-9]{32}\.webp$/);
      expect(send).toHaveBeenCalledTimes(1);
      const command = send.mock.calls[0]![0] as PutObjectCommand;
      expect(command).toBeInstanceOf(PutObjectCommand);
      expect(command.input.ContentType).toBe("image/webp");
      expect(command.input.ContentLength).toBe((command.input.Body as Buffer).length);
      expect(command.input.Body).not.toEqual(body);
      expect(command.input.IfNoneMatch).toBe("*");
    } finally { send.mockRestore(); }
  });
  it("rejects non-images without contacting storage", async () => {
    for (const key of keys) process.env[key] = "test";
    const send = spyOn(S3Client.prototype, "send").mockImplementation(async () => ({}));
    try {
      await expect(r2.storeImageUpload({ userId: "user123", prefix: "journals", body: Buffer.from("not an image") })).rejects.toThrow("INVALID_IMAGE");
      expect(send).not.toHaveBeenCalled();
    } finally { send.mockRestore(); }
  });
});
