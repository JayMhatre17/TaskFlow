import type { ImageStorageConfig } from "../config/api-runtime-config.js";
import {
  S3CompatibleImageStorage,
  type S3CommandClient,
} from "./s3-compatible-image-storage.js";

type R2Config = Extract<ImageStorageConfig, { provider: "r2" }>;

export class R2ImageStorage extends S3CompatibleImageStorage {
  constructor(config: R2Config, client?: S3CommandClient) {
    super({ ...config, region: "auto" }, client);
  }
}
