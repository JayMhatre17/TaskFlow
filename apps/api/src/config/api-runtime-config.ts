import "dotenv/config";
import { validateNodeEnvironment } from "./node-environment.js";

type RuntimeEnvironment = NodeJS.ProcessEnv;

export type ApiRuntimeConfig = {
  webOrigin: string;
  port: number;
  storage: ImageStorageConfig;
  initialSetupSecret?: string;
};

export type ImageStorageConfig =
  | { provider: "local" }
  | {
      provider: "r2";
      accountId: string;
      bucketName: string;
      accessKeyId: string;
      secretAccessKey: string;
      endpoint: string;
    }
  | {
      provider: "tigris";
      bucketName: string;
      accessKeyId: string;
      secretAccessKey: string;
      endpoint: string;
      region: string;
    };

const parseStorageEndpoint = (value: string, variableName: string) => {
  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${variableName} must be a valid HTTPS origin`);
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error(`${variableName} must be a valid HTTPS origin`);
  }

  return parsed.origin;
};

const parseHttpOrigin = (value: string, production: boolean) => {
  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    throw new Error("WEB_ORIGIN must be a valid HTTP(S) origin");
  }

  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error("WEB_ORIGIN must be a valid HTTP(S) origin");
  }

  if (production && parsed.protocol !== "https:") {
    throw new Error("WEB_ORIGIN must use HTTPS in production");
  }

  return parsed.origin;
};

const validatePostgresUrl = (value: string) => {
  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL");
  }

  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !parsed.hostname
  ) {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL");
  }
};

export const resolveApiRuntimeConfig = (
  env: RuntimeEnvironment,
): ApiRuntimeConfig => {
  const nodeEnvironment = validateNodeEnvironment(env.NODE_ENV);
  const production = nodeEnvironment === "production";
  const configuredOrigin = env.WEB_ORIGIN?.trim();

  if (production && !configuredOrigin) {
    throw new Error("WEB_ORIGIN is required in production");
  }

  const webOrigin = configuredOrigin
    ? parseHttpOrigin(configuredOrigin, production)
    : "http://localhost:3000";

  const databaseUrl = env.DATABASE_URL?.trim();
  if (production && !databaseUrl) {
    throw new Error("DATABASE_URL is required in production");
  }
  if (databaseUrl) validatePostgresUrl(databaseUrl);

  // Optional so already-initialized deployments can continue running without
  // a bootstrap credential. Setup itself fails closed while it is absent.
  const initialSetupSecret = env.TASKFLOW_INITIAL_SETUP_SECRET;
  if (
    initialSetupSecret !== undefined &&
    (!initialSetupSecret.trim() ||
      Buffer.byteLength(initialSetupSecret, "utf8") < 32)
  ) {
    throw new Error(
      "TASKFLOW_INITIAL_SETUP_SECRET must contain at least 32 bytes",
    );
  }

  // Test runs must never contact a real R2 account, even if a developer's
  // environment happens to contain production storage settings.
  const requestedStorageProvider = env.TASKFLOW_STORAGE_PROVIDER?.trim();
  if (production && !requestedStorageProvider) {
    throw new Error("TASKFLOW_STORAGE_PROVIDER is required in production");
  }

  const configuredStorageProvider =
    nodeEnvironment === "test"
      ? "local"
      : requestedStorageProvider || "local";
  if (
    configuredStorageProvider !== "local" &&
    configuredStorageProvider !== "r2" &&
    configuredStorageProvider !== "tigris"
  ) {
    throw new Error(
      "TASKFLOW_STORAGE_PROVIDER must be local, r2, or tigris",
    );
  }

  let storage: ImageStorageConfig = { provider: "local" };
  if (configuredStorageProvider === "r2") {
    const accountId = env.TASKFLOW_R2_ACCOUNT_ID?.trim();
    const bucketName = env.TASKFLOW_R2_BUCKET_NAME?.trim();
    const accessKeyId = env.TASKFLOW_R2_ACCESS_KEY_ID?.trim();
    const secretAccessKey = env.TASKFLOW_R2_SECRET_ACCESS_KEY;

    if (!accountId || !/^[a-f0-9]{32}$/i.test(accountId)) {
      throw new Error("TASKFLOW_R2_ACCOUNT_ID must be a 32-character account ID");
    }
    if (!bucketName || !/^(?=.{3,63}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(bucketName)) {
      throw new Error("TASKFLOW_R2_BUCKET_NAME must be a valid R2 bucket name");
    }
    if (!accessKeyId) {
      throw new Error("TASKFLOW_R2_ACCESS_KEY_ID is required when R2 storage is selected");
    }
    if (!secretAccessKey?.trim()) {
      throw new Error("TASKFLOW_R2_SECRET_ACCESS_KEY is required when R2 storage is selected");
    }

    const endpoint = parseStorageEndpoint(
      env.TASKFLOW_R2_ENDPOINT?.trim() ||
        `https://${accountId}.r2.cloudflarestorage.com`,
      "TASKFLOW_R2_ENDPOINT",
    );

    storage = {
      provider: "r2",
      accountId,
      bucketName,
      accessKeyId,
      secretAccessKey,
      endpoint,
    };
  } else if (configuredStorageProvider === "tigris") {
    const bucketName = env.TASKFLOW_TIGRIS_BUCKET_NAME?.trim();
    const endpoint = env.TASKFLOW_TIGRIS_ENDPOINT?.trim();
    const region = env.TASKFLOW_TIGRIS_REGION?.trim();
    const accessKeyId = env.TASKFLOW_TIGRIS_ACCESS_KEY_ID?.trim();
    const secretAccessKey = env.TASKFLOW_TIGRIS_SECRET_ACCESS_KEY;

    if (
      !bucketName ||
      !/^(?=.{3,63}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(bucketName)
    ) {
      throw new Error(
        "TASKFLOW_TIGRIS_BUCKET_NAME must be a valid bucket name",
      );
    }
    if (!endpoint) {
      throw new Error("TASKFLOW_TIGRIS_ENDPOINT is required when Tigris storage is selected");
    }
    if (!region) {
      throw new Error(
        "TASKFLOW_TIGRIS_REGION is required when Tigris storage is selected",
      );
    }
    if (!accessKeyId) {
      throw new Error(
        "TASKFLOW_TIGRIS_ACCESS_KEY_ID is required when Tigris storage is selected",
      );
    }
    if (!secretAccessKey?.trim()) {
      throw new Error(
        "TASKFLOW_TIGRIS_SECRET_ACCESS_KEY is required when Tigris storage is selected",
      );
    }

    storage = {
      provider: "tigris",
      bucketName,
      endpoint: parseStorageEndpoint(endpoint, "TASKFLOW_TIGRIS_ENDPOINT"),
      region,
      accessKeyId,
      secretAccessKey,
    };
  }

  if (
    production &&
    storage.provider === "local" &&
    !env.TASKFLOW_STORAGE_DIR?.trim()
  ) {
    throw new Error(
      "TASKFLOW_STORAGE_DIR is required when local storage is selected in production",
    );
  }

  const configuredPort = env.PORT?.trim();
  const port = configuredPort ? Number(configuredPort) : 4000;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }

  return {
    webOrigin,
    port,
    storage,
    ...(initialSetupSecret === undefined ? {} : { initialSetupSecret }),
  };
};

export const apiRuntimeConfig = resolveApiRuntimeConfig(process.env);
