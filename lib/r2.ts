import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
]);

type R2Config = {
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
  const publicUrl = process.env.R2_PUBLIC_URL;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl };
}

export function isR2Enabled(): boolean {
  return getR2Config() !== null;
}

function r2Client(config: R2Config): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

function extensionFor(contentType: string): string {
  switch (contentType) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "image/avif":
      return "avif";
    default:
      return "bin";
  }
}

export type ImageUploadSlot = {
  uploadUrl: string;
  publicUrl: string;
};

export async function createImageUpload(input: {
  userId: string;
  contentType: string;
  sizeBytes: number;
  prefix: "thumbnails" | "journals";
}): Promise<ImageUploadSlot> {
  const config = getR2Config();
  if (!config) throw new Error("R2_NOT_CONFIGURED");
  if (!ALLOWED_IMAGE_TYPES.has(input.contentType)) {
    throw new Error("INVALID_IMAGE_TYPE");
  }
  if (
    !Number.isFinite(input.sizeBytes) ||
    input.sizeBytes <= 0 ||
    input.sizeBytes > MAX_IMAGE_BYTES
  ) {
    throw new Error("INVALID_IMAGE_SIZE");
  }

  const random = crypto.randomUUID().replace(/-/g, "");
  const key = `${input.prefix}/${input.userId}/${random}.${extensionFor(input.contentType)}`;

  const uploadUrl = await getSignedUrl(
    r2Client(config),
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      ContentType: input.contentType,
      ContentLength: input.sizeBytes,
    }),
    { expiresIn: 300 },
  );

  return {
    uploadUrl,
    publicUrl: `${config.publicUrl.replace(/\/$/, "")}/${key}`,
  };
}
