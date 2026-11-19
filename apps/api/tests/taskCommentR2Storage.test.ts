import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";
import { validateCommentImage } from "../src/schema/taskCommentAttachment.schema.js";
import { R2ImageStorage } from "../src/storage/r2-image-storage.js";
import { storeValidatedCommentImages } from "../src/service/taskCommentAttachment.service.js";

const r2Config = {
  provider: "r2" as const,
  accountId: "a".repeat(32),
  bucketName: "taskflow-comments",
  accessKeyId: "test-only-access-key-id",
  secretAccessKey: "test-only-secret-access-key",
  endpoint: `https://${"a".repeat(32)}.r2.cloudflarestorage.com`,
};

const validImage = validateCommentImage({
  buffer: Buffer.from("89504e470d0a1a0a", "hex"),
  mimetype: "image/png",
  originalname: "test.png",
  size: 8,
});

const storageKey = "a468118a-a9f4-4a2b-9d81-88c14a0e1d89.png";

const createStorage = () => {
  const send = vi.fn<(...args: unknown[]) => Promise<unknown>>();
  const client = { send: send as unknown as S3Client["send"] };
  return { storage: new R2ImageStorage(r2Config, client), send };
};

const missingObject = () =>
  Object.assign(new Error("Object not found"), {
    name: "NoSuchKey",
    $metadata: { httpStatusCode: 404 },
  });

describe("R2 comment image storage", () => {
  it("uploads objects using validated internal storage keys", async () => {
    const { storage, send } = createStorage();
    send.mockResolvedValueOnce({});

    await storage.store(storageKey, validImage.bytes);

    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0]?.[0] as PutObjectCommand;
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toEqual({
      Bucket: r2Config.bucketName,
      Key: storageKey,
      Body: validImage.bytes,
    });
  });

  it("downloads an object body into a buffer", async () => {
    const { storage, send } = createStorage();
    const bytes = Uint8Array.from(validImage.bytes);
    send.mockResolvedValueOnce({
      Body: { transformToByteArray: vi.fn().mockResolvedValue(bytes) },
    });

    await expect(storage.retrieve(storageKey)).resolves.toEqual(
      Buffer.from(bytes),
    );
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(GetObjectCommand);
  });

  it("maps missing objects to null/false and makes deletion idempotent", async () => {
    const { storage, send } = createStorage();
    send
      .mockRejectedValueOnce(missingObject())
      .mockRejectedValueOnce(missingObject())
      .mockRejectedValueOnce(missingObject());

    await expect(storage.retrieve(storageKey)).resolves.toBeNull();
    await expect(storage.exists(storageKey)).resolves.toBe(false);
    await expect(storage.delete(storageKey)).resolves.toBeUndefined();
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(HeadObjectCommand);
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(DeleteObjectCommand);
  });

  it("rejects non-generated keys before sending provider requests", async () => {
    const { storage, send } = createStorage();

    await expect(storage.retrieve("../../private.png")).rejects.toThrow(
      "Invalid internal image storage key",
    );
    expect(send).not.toHaveBeenCalled();
  });

  it("deletes an uploaded R2 object if database persistence fails", async () => {
    const { storage, send } = createStorage();
    send.mockResolvedValueOnce({}).mockResolvedValueOnce({});

    await expect(
      storeValidatedCommentImages(
        [validImage],
        async () => {
          throw new Error("simulated persistence failure");
        },
        storage,
      ),
    ).rejects.toThrow("simulated persistence failure");

    expect(send).toHaveBeenCalledTimes(2);
    const put = send.mock.calls[0]?.[0] as PutObjectCommand;
    const remove = send.mock.calls[1]?.[0] as DeleteObjectCommand;
    expect(put).toBeInstanceOf(PutObjectCommand);
    expect(remove).toBeInstanceOf(DeleteObjectCommand);
    expect(remove.input.Key).toBe(put.input.Key);
  });

  it("attempts to remove a potentially stored object when upload fails", async () => {
    const { storage, send } = createStorage();
    const uploadError = new Error("simulated R2 upload failure");
    send.mockRejectedValueOnce(uploadError).mockResolvedValueOnce({});
    const persist = vi.fn(async () => undefined);

    await expect(
      storeValidatedCommentImages([validImage], persist, storage),
    ).rejects.toBe(uploadError);

    expect(persist).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(PutObjectCommand);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(DeleteObjectCommand);
  });
});
