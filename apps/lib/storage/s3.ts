import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { env } from "../env";
import type { StorageDriver } from "./index";
import { contentTypeOf } from "./local";

/**
 * S3-compatible storage: MinIO locally, any cloud S3 in production. forcePathStyle is
 * required for MinIO — it cannot do virtual-hosted bucket names.
 */
export function s3Driver(): StorageDriver {
  const config = env();
  const bucket = config.S3_BUCKET;

  if (!bucket) {
    throw new Error("STORAGE_DRIVER=s3 requires S3_BUCKET to be set");
  }

  const client = new S3Client({
    region: config.S3_REGION,
    endpoint: config.S3_ENDPOINT,
    forcePathStyle: Boolean(config.S3_ENDPOINT),
    credentials:
      config.S3_ACCESS_KEY && config.S3_SECRET_KEY
        ? { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY }
        : undefined
  });

  return {
    async put(key, body, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: "public, max-age=31536000, immutable"
        })
      );
    },

    async read(key) {
      try {
        const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        const body = Buffer.from(await response.Body!.transformToByteArray());
        return { body, contentType: response.ContentType ?? contentTypeOf(key) };
      } catch {
        return null;
      }
    },

    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    }
  };
}
