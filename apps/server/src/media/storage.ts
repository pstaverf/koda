import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Readable } from "node:stream";
import { env } from "../env.js";

const credentials = {
  accessKeyId: env.s3.accessKey,
  secretAccessKey: env.s3.secretKey
};

export const s3 = new S3Client({
  region: env.s3.region,
  endpoint: env.s3.endpoint,
  forcePathStyle: env.s3.forcePathStyle,
  credentials
});

const s3Signer = new S3Client({
  region: env.s3.region,
  endpoint: env.s3.publicEndpoint,
  forcePathStyle: env.s3.forcePathStyle,
  credentials
});

export const putObject = async (key: string, body: Buffer, contentType: string): Promise<void> => {
  await s3.send(new PutObjectCommand({ Bucket: env.s3.bucket, Key: key, Body: body, ContentType: contentType }));
};

export const getObject = async (
  key: string
): Promise<{ body: Readable; contentType: string; contentLength: number | null }> => {
  const result = await s3.send(new GetObjectCommand({ Bucket: env.s3.bucket, Key: key }));
  if (result.Body === undefined) {
    throw new Error("missing object body");
  }
  return {
    body: result.Body as Readable,
    contentType: result.ContentType ?? "application/octet-stream",
    contentLength: result.ContentLength ?? null
  };
};

export const deleteObject = async (key: string): Promise<void> => {
  await s3.send(new DeleteObjectCommand({ Bucket: env.s3.bucket, Key: key }));
};

export const presignedGetUrl = async (key: string): Promise<string> =>
  getSignedUrl(s3Signer, new GetObjectCommand({ Bucket: env.s3.bucket, Key: key }), {
    expiresIn: env.s3.urlTtlSeconds
  });

export const presignedGetUrlOrNull = async (key: string | null): Promise<string | null> =>
  key === null ? null : presignedGetUrl(key);
