import { apiRuntimeConfig } from "../config/api-runtime-config.js";
import type { ImageStorageConfig } from "../config/api-runtime-config.js";
import type { ImageStorage } from "./image-storage.js";
import { LocalImageStorage } from "./local-image-storage.js";
import { R2ImageStorage } from "./r2-image-storage.js";
import { TigrisImageStorage } from "./tigris-image-storage.js";

export type ImageStorageFactories = {
  local?: () => ImageStorage;
  r2?: (config: Extract<ImageStorageConfig, { provider: "r2" }>) => ImageStorage;
  tigris?: (
    config: Extract<ImageStorageConfig, { provider: "tigris" }>,
  ) => ImageStorage;
};

export const createImageStorage = (
  config: ImageStorageConfig,
  factories: ImageStorageFactories = {},
): ImageStorage => {
  if (config.provider === "r2") {
    return factories.r2?.(config) ?? new R2ImageStorage(config);
  }
  if (config.provider === "tigris") {
    return factories.tigris?.(config) ?? new TigrisImageStorage(config);
  }
  return factories.local?.() ?? new LocalImageStorage();
};

let defaultStorage: ImageStorage | undefined;

export const getTaskCommentImageStorage = (): ImageStorage => {
  defaultStorage ??= createImageStorage(apiRuntimeConfig.storage);
  return defaultStorage;
};
