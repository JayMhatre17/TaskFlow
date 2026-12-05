import { describe, expect, it } from "vitest";
import { LocalImageStorage } from "../src/storage/local-image-storage.js";
import { createImageStorage } from "../src/storage/image-storage-provider.js";
import type { ImageStorage } from "../src/storage/image-storage.js";

const fakeStorage = (): ImageStorage => ({
  store: async () => undefined,
  retrieve: async () => null,
  delete: async () => undefined,
  exists: async () => false,
});

describe("image storage provider selection", () => {
  it("keeps local filesystem storage available", () => {
    expect(createImageStorage({ provider: "local" })).toBeInstanceOf(
      LocalImageStorage,
    );
  });

  it("initializes only the selected provider without constructing an external client in tests", () => {
    const calls: string[] = [];
    const factories = {
      local: () => {
        calls.push("local");
        return fakeStorage();
      },
      r2: () => {
        calls.push("r2");
        return fakeStorage();
      },
      tigris: () => {
        calls.push("tigris");
        return fakeStorage();
      },
    };

    createImageStorage({ provider: "local" }, factories);
    expect(calls).toEqual(["local"]);

    calls.length = 0;
    createImageStorage({
        provider: "r2",
        accountId: "a".repeat(32),
        bucketName: "taskflow-comments",
        accessKeyId: "test-only-access-key-id",
        secretAccessKey: "test-only-secret-access-key",
        endpoint: `https://${"a".repeat(32)}.r2.cloudflarestorage.com`,
      }, factories);
    expect(calls).toEqual(["r2"]);

    calls.length = 0;
    createImageStorage({
      provider: "tigris",
      bucketName: "taskflow-production-uploads",
      endpoint: "https://t3.storage.dev",
      region: "auto",
      accessKeyId: "test-only-tigris-access-key-id",
      secretAccessKey: "test-only-tigris-secret-access-key",
    }, factories);
    expect(calls).toEqual(["tigris"]);
  });
});
