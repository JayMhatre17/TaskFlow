export interface ImageStorage {
  store(storageKey: string, bytes: Buffer): Promise<void>;
  retrieve(storageKey: string): Promise<Buffer | null>;
  delete(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
}
