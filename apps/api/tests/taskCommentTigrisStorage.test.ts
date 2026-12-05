import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";
import { TigrisImageStorage } from "../src/storage/tigris-image-storage.js";

const tigrisConfig = {
  provider: "tigris" as const,
  bucketName: "taskflow-production-uploads",
  endpoint: "https://t3.storage.dev",
  region: "auto",
  accessKeyId: "test-only-tigris-access-key-id",
  secretAccessKey: "test-only-tigris-secret-access-key",
};

const storageKey = "a468118a-a9f4-4a2b-9d81-88c14a0e1d89.png";
const imageBytes = Buffer.from("89504e470d0a1a0a", "hex");

const createStorage = () => {
  const send = vi.fn<(...args: unknown[]) => Promise<unknown>>();
  const client = { send: send as unknown as S3Client["send"] };
  return { storage: new TigrisImageStorage(tigrisConfig, client), send };
};

const missingObject = () =>
  Object.assign(new Error("Object not found"), {
    name: "NoSuchKey",
    $metadata: { httpStatusCode: 404 },
  });

describe("Tigris image storage", () => {
  it("uploads objects using the configured bucket and generated storage key", async () => {
    const { storage, send } = createStorage();
    send.mockResolvedValueOnce({});

    await storage.store(storageKey, imageBytes);

    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(PutObjectCommand);
    expect((send.mock.calls[0]?.[0] as PutObjectCommand).input).toEqual({
      Bucket: tigrisConfig.bucketName,
      Key: storageKey,
      Body: imageBytes,
    });
  });

  it("downloads an object body into a buffer", async () => {
    const { storage, send } = createStorage();
    const bytes = Uint8Array.from(imageBytes);
    send.mockResolvedValueOnce({
      Body: { transformToByteArray: vi.fn().mockResolvedValue(bytes) },
    });

    await expect(storage.retrieve(storageKey)).resolves.toEqual(
      Buffer.from(bytes),
    );
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(GetObjectCommand);
  });

  it("checks existence and deletes objects", async () => {
    const { storage, send } = createStorage();
    send.mockResolvedValueOnce({}).mockResolvedValueOnce({});

    await expect(storage.exists(storageKey)).resolves.toBe(true);
    await expect(storage.delete(storageKey)).resolves.toBeUndefined();

    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(HeadObjectCommand);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(DeleteObjectCommand);
  });

  it("maps missing objects to null/false and keeps deletion idempotent", async () => {
    const { storage, send } = createStorage();
    send
      .mockRejectedValueOnce(missingObject())
      .mockRejectedValueOnce(missingObject())
      .mockRejectedValueOnce(missingObject());

    await expect(storage.retrieve(storageKey)).resolves.toBeNull();
    await expect(storage.exists(storageKey)).resolves.toBe(false);
    await expect(storage.delete(storageKey)).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("rejects unsafe keys before sending provider requests", async () => {
    const { storage, send } = createStorage();

    await expect(storage.retrieve("../../private.png")).rejects.toThrow(
      "Invalid internal image storage key",
    );
    expect(send).not.toHaveBeenCalled();
  });
});
