import type { ImageStorageConfig } from "../config/api-runtime-config.js";
import {
  S3CompatibleImageStorage,
  type S3CommandClient,
} from "./s3-compatible-image-storage.js";

type TigrisConfig = Extract<ImageStorageConfig, { provider: "tigris" }>;

export class TigrisImageStorage extends S3CompatibleImageStorage {
  constructor(config: TigrisConfig, client?: S3CommandClient) {
    super(config, client);
  }
}
