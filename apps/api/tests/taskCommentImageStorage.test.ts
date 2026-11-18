import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { validateCommentImage } from "../src/schema/taskCommentAttachment.schema.js";
import { LocalImageStorage } from "../src/storage/local-image-storage.js";
import { storeValidatedCommentImages } from "../src/service/taskCommentAttachment.service.js";

const temporaryDirectories: string[] = [];

const createStorage = async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "taskflow-comment-images-"));
  temporaryDirectories.push(directory);
  return new LocalImageStorage(directory);
};

const png = validateCommentImage({
  buffer: Buffer.from("89504e470d0a1a0a", "hex"),
  mimetype: "image/png",
  originalname: "test.png",
  size: 8,
});

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("local comment image storage", () => {
  it("stores, retrieves, checks, and deletes an internally keyed image", async () => {
    const storage = await createStorage();
    const key = "a468118a-a9f4-4a2b-9d81-88c14a0e1d89.png";

    await storage.store(key, png.bytes);
    expect(await storage.exists(key)).toBe(true);
    expect(await storage.retrieve(key)).toEqual(png.bytes);
    await storage.delete(key);
    expect(await storage.exists(key)).toBe(false);
    expect(await storage.retrieve(key)).toBeNull();
  });

  it("rejects path traversal keys and never creates files outside its root", async () => {
    const storage = await createStorage();
    await expect(storage.retrieve("../outside.png")).rejects.toThrow(
      "Invalid internal image storage key",
    );
    await expect(storage.store("..\\outside.png", png.bytes)).rejects.toThrow(
      "Invalid internal image storage key",
    );
    expect(await readdir(storage.directory)).toEqual([]);
  });

  it("deletes stored files when the database persistence callback fails", async () => {
    const storage = await createStorage();

    await expect(
      storeValidatedCommentImages(
        [png],
        async () => {
          throw new Error("simulated persistence failure");
        },
        storage,
      ),
    ).rejects.toThrow("simulated persistence failure");

    expect(await readdir(storage.directory)).toEqual([]);
  });
});
