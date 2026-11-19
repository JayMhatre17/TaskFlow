import { mkdir, open, readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { ImageStorage } from "./image-storage.js";
import { assertValidImageStorageKey } from "./storage-key.js";

const resolveStorageDirectory = () => {
  const configured = process.env.TASKFLOW_STORAGE_DIR;
  return path.resolve(
    configured ?? path.join(process.cwd(), ".storage", "task-comment-images"),
  );
};

export class LocalImageStorage implements ImageStorage {
  readonly directory: string;

  constructor(directory = resolveStorageDirectory()) {
    this.directory = path.resolve(directory);
  }

  private getObjectPath(storageKey: string) {
    assertValidImageStorageKey(storageKey);

    const objectPath = path.resolve(this.directory, storageKey);
    if (path.dirname(objectPath) !== this.directory) {
      throw new Error("Image storage key escaped the storage directory");
    }
    return objectPath;
  }

  async store(storageKey: string, bytes: Buffer) {
    const objectPath = this.getObjectPath(storageKey);
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const file = await open(objectPath, "wx", 0o600);
    try {
      await file.writeFile(bytes);
      await file.close();
    } catch (error) {
      try {
        await file.close();
      } catch {
        // Keep the original write or close error.
      }
      try {
        await unlink(objectPath);
      } catch {
        // Keep the original write error; a partial file is never returned.
      }
      throw error;
    }
  }

  async retrieve(storageKey: string) {
    const objectPath = this.getObjectPath(storageKey);
    try {
      return await readFile(objectPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async delete(storageKey: string) {
    const objectPath = this.getObjectPath(storageKey);
    try {
      await unlink(objectPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  async exists(storageKey: string) {
    const objectPath = this.getObjectPath(storageKey);
    try {
      return (await stat(objectPath)).isFile();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  }
}

let defaultStorage: LocalImageStorage | undefined;

export const getTaskCommentImageStorage = (): ImageStorage => {
  defaultStorage ??= new LocalImageStorage();
  return defaultStorage;
};
