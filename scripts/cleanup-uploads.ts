#!/usr/bin/env bun
import { DeleteObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { prisma } from "../lib/prisma";
import { getR2Config, r2Client } from "../lib/r2";
import { cleanupUnusedUploads } from "../lib/upload-cleanup";
import { isUploadPrefix, uploadPrefixes } from "../lib/upload-prefixes";

const args = process.argv.slice(2);
const prefix = args.find((arg) => arg.startsWith("--prefix="))?.slice(9);
if (!isUploadPrefix(prefix)) {
  throw new Error(`Specify --prefix=<one of: ${uploadPrefixes.join(", ")}>`);
}
const config = getR2Config();
if (!config) throw new Error("R2_NOT_CONFIGURED");
const client = r2Client(config);
try {
  const result = await cleanupUnusedUploads({
    list: async (prefix, cursor) => {
      const page = await client.send(new ListObjectsV2Command({
        Bucket: config.bucket, Prefix: `${prefix}/`, MaxKeys: 100, ContinuationToken: cursor,
      }));
      if (page.IsTruncated && !page.NextContinuationToken) throw new Error("Missing continuation token");
      return {
        objects: (page.Contents ?? []).filter((item) => item.Key).map((item) => ({ key: item.Key!, lastModified: item.LastModified, etag: item.ETag })),
        nextCursor: page.IsTruncated ? page.NextContinuationToken : undefined,
      };
    },
    isReferenced: async (key) => {
      const [project, journal, submission, user, shop] = await Promise.all([
        prisma.project.findFirst({ where: { OR: [{ thumbnailUrl: { contains: key } }, { description: { contains: key } }] }, select: { id: true } }),
        prisma.journalEntry.findFirst({ where: { OR: [
          { content: { contains: key } },
          { imageUrls: { has: `${config.publicUrl.replace(/\/$/, "")}/${key}` } },
        ] }, select: { id: true } }),
        prisma.submission.findFirst({ where: { OR: [{ image: { contains: key } }, { shippedThumbnailUrl: { contains: key } }, { description: { contains: key } }] }, select: { id: true } }),
        prisma.user.findFirst({ where: { image: { contains: key } }, select: { id: true } }),
        prisma.shopItem.findFirst({ where: { OR: [{ imageUrl: { contains: key } }, { description: { contains: key } }] }, select: { id: true } }),
      ]);
      if (project || journal || submission || user || shop) return true;
      const rows = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "JournalEntry"
        WHERE EXISTS (SELECT 1 FROM unnest("imageUrls") AS image_url WHERE strpos(image_url, ${key}) > 0)
        LIMIT 1
      `;
      return rows.length > 0;
    },
    remove: async (object) => {
      await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: object.key, IfMatch: object.etag }));
    },
  }, {
    prefix,
    cursor: args.find((arg) => arg.startsWith("--cursor="))?.slice(9),
    apply: args.includes("--apply"),
    writesPaused: args.includes("--writes-paused"),
  });
  console.log(JSON.stringify({ prefix, ...result }));
} finally {
  client.destroy();
  await prisma.$disconnect();
}
