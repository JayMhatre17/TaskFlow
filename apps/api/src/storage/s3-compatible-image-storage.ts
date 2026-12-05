import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { ImageStorage } from "./image-storage.js";
import { assertValidImageStorageKey } from "./storage-key.js";

export type S3CompatibleImageStorageConfig = {
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint: string;
  region: string;
};

export type S3CommandClient = Pick<S3Client, "send">;

const isMissingObject = (error: unknown) => {
  if (!error || typeof error !== "object") return false;
  const providerError = error as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    providerError.$metadata?.httpStatusCode === 404 ||
    ["NoSuchKey", "NoSuchObject", "NotFound"].includes(
      providerError.name ?? providerError.Code ?? "",
    )
  );
};

export class S3CompatibleImageStorage implements ImageStorage {
  private readonly client: S3CommandClient;

  constructor(
    private readonly config: S3CompatibleImageStorageConfig,
    client?: S3CommandClient,
  ) {
    this.client =
      client ??
      new S3Client({
        region: config.region,
        endpoint: config.endpoint,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
        forcePathStyle: false,
      });
  }

  async store(storageKey: string, bytes: Buffer) {
    assertValidImageStorageKey(storageKey);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.config.bucketName,
        Key: storageKey,
        Body: bytes,
      }),
    );
  }

  async retrieve(storageKey: string) {
    assertValidImageStorageKey(storageKey);
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.config.bucketName,
          Key: storageKey,
        }),
      );
      if (!response.Body) return null;
      return Buffer.from(await response.Body.transformToByteArray());
    } catch (error) {
      if (isMissingObject(error)) return null;
      throw error;
    }
  }

  async delete(storageKey: string) {
    assertValidImageStorageKey(storageKey);
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.config.bucketName,
          Key: storageKey,
        }),
      );
    } catch (error) {
      if (!isMissingObject(error)) throw error;
    }
  }

  async exists(storageKey: string) {
    assertValidImageStorageKey(storageKey);
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.config.bucketName,
          Key: storageKey,
        }),
      );
      return true;
    } catch (error) {
      if (isMissingObject(error)) return false;
      throw error;
    }
  }
}
