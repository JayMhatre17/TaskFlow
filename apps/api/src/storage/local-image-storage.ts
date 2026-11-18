import { mkdir, open, readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { ImageStorage } from "./image-storage.js";

const STORAGE_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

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
    if (!STORAGE_KEY_PATTERN.test(storageKey)) {
      throw new Error("Invalid internal image storage key");
    }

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
