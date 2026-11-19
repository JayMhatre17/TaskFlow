const IMAGE_STORAGE_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

export const assertValidImageStorageKey = (storageKey: string) => {
  if (!IMAGE_STORAGE_KEY_PATTERN.test(storageKey)) {
    throw new Error("Invalid internal image storage key");
  }
};
