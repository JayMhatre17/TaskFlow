import { describe, expect, it } from "vitest";
import { resolveApiRuntimeConfig } from "../src/config/api-runtime-config.js";

const productionEnv = {
  NODE_ENV: "production",
  WEB_ORIGIN: "https://taskflow.example",
  DATABASE_URL: "postgresql://db.example/taskflow",
  TASKFLOW_STORAGE_PROVIDER: "local",
  TASKFLOW_STORAGE_DIR: "/var/lib/taskflow/images",
};
const r2Environment = {
  NODE_ENV: "production",
  WEB_ORIGIN: "https://taskflow.example",
  DATABASE_URL: "postgresql://db.example/taskflow",
  TASKFLOW_STORAGE_PROVIDER: "r2",
  TASKFLOW_R2_ACCOUNT_ID: "a".repeat(32),
  TASKFLOW_R2_BUCKET_NAME: "taskflow-comments",
  TASKFLOW_R2_ACCESS_KEY_ID: "test-only-access-key-id",
  TASKFLOW_R2_SECRET_ACCESS_KEY: "test-only-secret-access-key",
};

describe("API runtime configuration", () => {
  it("rejects missing or invalid NODE_ENV values", () => {
    expect(() => resolveApiRuntimeConfig({})).toThrow(
      'NODE_ENV must be set to "development", "test", or "production"',
    );
    expect(() => resolveApiRuntimeConfig({ NODE_ENV: "prodution" })).toThrow(
      'NODE_ENV must be set to "development", "test", or "production"',
    );
  });

  it("requires an explicit origin in production", () => {
    expect(() =>
      resolveApiRuntimeConfig({
        NODE_ENV: "production",
        DATABASE_URL: productionEnv.DATABASE_URL,
        TASKFLOW_STORAGE_DIR: productionEnv.TASKFLOW_STORAGE_DIR,
      }),
    ).toThrow(
      "WEB_ORIGIN is required in production",
    );
  });

  it("rejects invalid or insecure production origins", () => {
    expect(() =>
      resolveApiRuntimeConfig({
        ...productionEnv,
        WEB_ORIGIN: "not-an-origin",
      }),
    ).toThrow("WEB_ORIGIN must be a valid HTTP(S) origin");

    expect(() =>
      resolveApiRuntimeConfig({
        ...productionEnv,
        WEB_ORIGIN: "http://taskflow.example",
      }),
    ).toThrow("WEB_ORIGIN must use HTTPS in production");
  });

  it("accepts and normalizes a valid production origin", () => {
    expect(
      resolveApiRuntimeConfig({
        ...productionEnv,
        WEB_ORIGIN: "https://taskflow.example/",
        PORT: "8080",
      }),
    ).toEqual({
      webOrigin: "https://taskflow.example",
      port: 8080,
      storage: { provider: "local" },
    });
  });

  it("requires production database and durable storage configuration", () => {
    expect(() =>
      resolveApiRuntimeConfig({
        NODE_ENV: "production",
        WEB_ORIGIN: productionEnv.WEB_ORIGIN,
        TASKFLOW_STORAGE_DIR: productionEnv.TASKFLOW_STORAGE_DIR,
      }),
    ).toThrow(
      "DATABASE_URL is required in production",
    );

    expect(() =>
      resolveApiRuntimeConfig({
        NODE_ENV: "production",
        WEB_ORIGIN: productionEnv.WEB_ORIGIN,
        DATABASE_URL: productionEnv.DATABASE_URL,
        TASKFLOW_STORAGE_PROVIDER: "local",
      }),
    ).toThrow(
      "TASKFLOW_STORAGE_DIR is required when local storage is selected in production",
    );
  });

  it("requires an explicit supported storage provider in production", () => {
    const { TASKFLOW_STORAGE_PROVIDER: _provider, ...withoutProvider } = productionEnv;
    expect(() => resolveApiRuntimeConfig(withoutProvider)).toThrow(
      "TASKFLOW_STORAGE_PROVIDER is required in production",
    );

    expect(() =>
      resolveApiRuntimeConfig({
        ...productionEnv,
        TASKFLOW_STORAGE_PROVIDER: "filesystem",
      }),
    ).toThrow("TASKFLOW_STORAGE_PROVIDER must be either local or r2");
  });

  it("accepts production local storage only when a storage directory is configured", () => {
    expect(
      resolveApiRuntimeConfig({ ...productionEnv }).storage,
    ).toEqual({ provider: "local" });
    const { TASKFLOW_STORAGE_DIR: _directory, ...withoutDirectory } = productionEnv;
    expect(() => resolveApiRuntimeConfig(withoutDirectory)).toThrow(
      "TASKFLOW_STORAGE_DIR is required when local storage is selected in production",
    );
  });

  it("keeps local development defaults and rejects invalid ports", () => {
    expect(
      resolveApiRuntimeConfig({ NODE_ENV: "development" }),
    ).toEqual({
      webOrigin: "http://localhost:3000",
      port: 4000,
      storage: { provider: "local" },
    });

    expect(() =>
      resolveApiRuntimeConfig({ ...productionEnv, PORT: "0" }),
    ).toThrow("PORT must be an integer between 1 and 65535");
  });

  it("accepts test mode and always selects local storage", () => {
    expect(
      resolveApiRuntimeConfig({
        NODE_ENV: "test",
        TASKFLOW_STORAGE_PROVIDER: "r2",
        TASKFLOW_R2_ACCOUNT_ID: "invalid",
      }),
    ).toMatchObject({
      webOrigin: "http://localhost:3000",
      port: 4000,
      storage: { provider: "local" },
    });
  });

  it("keeps the bootstrap secret optional but rejects weak configured values", () => {
    expect(resolveApiRuntimeConfig(productionEnv).initialSetupSecret).toBeUndefined();
    expect(
      resolveApiRuntimeConfig({
        ...productionEnv,
        TASKFLOW_INITIAL_SETUP_SECRET: "s".repeat(32),
      }).initialSetupSecret,
    ).toBe("s".repeat(32));

    expect(() =>
      resolveApiRuntimeConfig({
        ...productionEnv,
        TASKFLOW_INITIAL_SETUP_SECRET: "too-short",
      }),
    ).toThrow("TASKFLOW_INITIAL_SETUP_SECRET must contain at least 32 bytes");

    expect(() =>
      resolveApiRuntimeConfig({
        ...productionEnv,
        TASKFLOW_INITIAL_SETUP_SECRET: " ".repeat(32),
      }),
    ).toThrow("TASKFLOW_INITIAL_SETUP_SECRET must contain at least 32 bytes");
  });

  it("validates R2 settings only when R2 is selected", () => {
    expect(resolveApiRuntimeConfig(r2Environment).storage).toEqual({
      provider: "r2",
      accountId: r2Environment.TASKFLOW_R2_ACCOUNT_ID,
      bucketName: r2Environment.TASKFLOW_R2_BUCKET_NAME,
      accessKeyId: r2Environment.TASKFLOW_R2_ACCESS_KEY_ID,
      secretAccessKey: r2Environment.TASKFLOW_R2_SECRET_ACCESS_KEY,
      endpoint: `https://${r2Environment.TASKFLOW_R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    });

    expect(() =>
      resolveApiRuntimeConfig({
        NODE_ENV: "development",
        TASKFLOW_STORAGE_PROVIDER: "invalid",
      }),
    ).toThrow("TASKFLOW_STORAGE_PROVIDER must be either local or r2");

    expect(() =>
      resolveApiRuntimeConfig({
        ...r2Environment,
        TASKFLOW_R2_SECRET_ACCESS_KEY: undefined,
      }),
    ).toThrow(
      "TASKFLOW_R2_SECRET_ACCESS_KEY is required when R2 storage is selected",
    );

    expect(() =>
      resolveApiRuntimeConfig({
        ...r2Environment,
        TASKFLOW_R2_ENDPOINT: "http://r2.example.invalid",
      }),
    ).toThrow("TASKFLOW_R2_ENDPOINT must be a valid HTTPS origin");
  });

  it.each([
    ["TASKFLOW_R2_ACCOUNT_ID", { TASKFLOW_R2_ACCOUNT_ID: "" }, "32-character account ID"],
    ["TASKFLOW_R2_BUCKET_NAME", { TASKFLOW_R2_BUCKET_NAME: "" }, "valid R2 bucket name"],
    ["TASKFLOW_R2_ACCESS_KEY_ID", { TASKFLOW_R2_ACCESS_KEY_ID: "" }, "is required when R2 storage is selected"],
    ["TASKFLOW_R2_SECRET_ACCESS_KEY", { TASKFLOW_R2_SECRET_ACCESS_KEY: " " }, "is required when R2 storage is selected"],
  ])("rejects missing or invalid %s when R2 is selected", (_name, override, message) => {
    expect(() => resolveApiRuntimeConfig({ ...r2Environment, ...override })).toThrow(
      message,
    );
  });

  it("accepts a custom HTTPS R2 endpoint and does not require R2 credentials for local storage", () => {
    expect(
      resolveApiRuntimeConfig({
        ...r2Environment,
        TASKFLOW_R2_ENDPOINT: "https://s3.example.invalid/",
      }).storage,
    ).toMatchObject({ endpoint: "https://s3.example.invalid" });

    expect(resolveApiRuntimeConfig(productionEnv).storage).toEqual({
      provider: "local",
    });

    expect(
      resolveApiRuntimeConfig({
        NODE_ENV: "test",
        TASKFLOW_STORAGE_PROVIDER: "invalid",
        TASKFLOW_R2_ACCOUNT_ID: "invalid",
        TASKFLOW_R2_BUCKET_NAME: "invalid",
        TASKFLOW_R2_ACCESS_KEY_ID: "",
        TASKFLOW_R2_SECRET_ACCESS_KEY: "",
      }).storage,
    ).toEqual({ provider: "local" });
  });
});
