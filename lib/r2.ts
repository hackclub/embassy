import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { normalizeImage, type UploadPrefix } from "./image-upload";
import { imagePublicBase } from "./r2-public-url";

export { MAX_IMAGE_BYTES } from "./image-upload";

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl: string;
};

export function getR2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET;
  // Falls back to AUTH_URL + /api/images; see lib/r2-public-url.ts.
  const publicUrl = imagePublicBase();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl };
}

export function isR2Enabled(): boolean {
  return getR2Config() !== null;
}

export function r2Client(config: R2Config): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

/** Called only after authentication and atomic quota reservation in /api/uploads. */
export async function storeImageUpload(input: {
  userId: string;
  prefix: UploadPrefix;
  body: Buffer;
}): Promise<string> {
  const config = getR2Config();
  if (!config) throw new Error("R2_NOT_CONFIGURED");
  if (!/^[a-zA-Z0-9_-]+$/.test(input.userId) || !["thumbnails", "journals"].includes(input.prefix)) {
    throw new Error("INVALID_IMAGE");
  }
  const body = await normalizeImage(input.body);
  const random = crypto.randomUUID().replace(/-/g, "");
  const key = `${input.prefix}/${input.userId}/${random}.webp`;
  const client = r2Client(config);
  try {
    await client.send(new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: body,
      ContentType: "image/webp",
      ContentLength: body.length,
      ContentDisposition: "inline",
      CacheControl: "public, max-age=31536000, immutable",
      IfNoneMatch: "*",
    }), { abortSignal: AbortSignal.timeout(15_000) });
  } finally {
    client.destroy();
  }
  return `${config.publicUrl.replace(/\/$/, "")}/${key}`;
}
