import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import {
  normalizeImage,
  isUploadPrefix,
  type UploadPrefix,
} from "./image-upload";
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
  const publicUrl = imagePublicBase();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl };
}

export function isR2Enabled(): boolean {
  return getR2Config() !== null;
}

/**
 * Memoised per R2 account. The AWS SDK keeps a connection pool inside the
 * client, so constructing one per request paid a fresh TLS handshake and threw
 * that pool away on every upload and every image GET.
 */
const globalForR2 = globalThis as unknown as {
  r2Client?: S3Client;
  r2ClientAccountId?: string;
};

export function r2Client(config: R2Config): S3Client {
  if (
    globalForR2.r2Client &&
    globalForR2.r2ClientAccountId === config.accountId
  ) {
    return globalForR2.r2Client;
  }
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  globalForR2.r2Client = client;
  globalForR2.r2ClientAccountId = config.accountId;
  return client;
}

/** Called only after authentication and atomic quota reservation in /api/uploads. */
export async function storeImageUpload(input: {
  userId: string;
  prefix: UploadPrefix;
  body: Buffer;
}): Promise<string> {
  const config = getR2Config();
  if (!config) throw new Error("R2_NOT_CONFIGURED");
  if (!/^[a-zA-Z0-9_-]+$/.test(input.userId) || !isUploadPrefix(input.prefix)) {
    throw new Error("INVALID_IMAGE");
  }
  const body = await normalizeImage(input.body);
  const random = crypto.randomUUID().replace(/-/g, "");
  const key = `${input.prefix}/${input.userId}/${random}.webp`;
  const client = r2Client(config);
  // No `finally { client.destroy() }`: the client is a process-wide singleton
  // now, so tearing it down would break the next request's pooled connection.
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
  return `${config.publicUrl.replace(/\/$/, "")}/${key}`;
}
