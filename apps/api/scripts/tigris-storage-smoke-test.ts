import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync, type Dirent } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";
import {
  validateDescriptionImage,
  type ValidatedDescriptionImage,
} from "../src/schema/descriptionImage.schema.js";
import { TigrisImageStorage } from "../src/storage/tigris-image-storage.js";

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testEnvironmentFile = path.join(apiRoot, ".env.tigris.test");
const localImageDirectory = path.join(
  apiRoot,
  ".storage",
  "task-comment-images",
);
const productionBucketName = "taskflow-production-uploads";
const requiredTestBucketConfirmation =
  "I_CONFIRM_THIS_IS_A_NON_PRODUCTION_TEST_BUCKET";

type FailureSummary = {
  stage: string;
  category: string;
  httpStatusCode?: number;
};

class SmokeTestFailure extends Error {
  constructor(name: string) {
    super();
    this.name = name;
  }
}

const safeErrorCategory = (error: unknown, stage: string) => {
  if (error && typeof error === "object") {
    const providerError = error as {
      name?: unknown;
      Code?: unknown;
    };
    for (const candidate of [providerError.name, providerError.Code]) {
      if (
        typeof candidate === "string" &&
        candidate.length <= 64 &&
        /^[A-Za-z][A-Za-z0-9_.-]*$/.test(candidate) &&
        candidate !== "Error"
      ) {
        return candidate;
      }
    }
  }

  if (stage === "Environment/configuration validation") {
    return "ConfigurationError";
  }
  if (stage === "Local image reading") return "LocalImageError";
  return "ProviderOperationError";
};

const summarizeFailure = (stage: string, error: unknown): FailureSummary => {
  const summary: FailureSummary = {
    stage,
    category: safeErrorCategory(error, stage),
  };

  if (error && typeof error === "object") {
    const statusCode = (error as { $metadata?: { httpStatusCode?: unknown } })
      .$metadata?.httpStatusCode;
    if (
      typeof statusCode === "number" &&
      Number.isInteger(statusCode) &&
      statusCode >= 100 &&
      statusCode <= 599
    ) {
      summary.httpStatusCode = statusCode;
    }
  }

  return summary;
};

const reportFailure = (label: string, failure: FailureSummary) => {
  const status = failure.httpStatusCode === undefined
    ? ""
    : `; HTTP status: ${failure.httpStatusCode}`;
  console.error(
    `${label} at stage "${failure.stage}"; category: ${failure.category}${status}.`,
  );
};

const loadTestConfig = () => {
  let fileContents: Buffer;
  try {
    fileContents = readFileSync(testEnvironmentFile);
  } catch {
    throw new Error("The dedicated Tigris test environment file is unavailable");
  }

  // Parse this file directly. Do not load dotenv defaults or apps/api/.env.
  const values = parse(fileContents);
  const required = (name: string) => {
    const value = values[name]?.trim();
    if (!value) throw new Error(`${name} is required in the dedicated test file`);
    return value;
  };

  const bucketName = required("TASKFLOW_TIGRIS_TEST_BUCKET_NAME");
  if (bucketName === productionBucketName) {
    throw new Error("The production bucket is forbidden for this smoke test");
  }
  if (!/^(?=.{3,63}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(bucketName)) {
    throw new Error("The designated Tigris test bucket name is invalid");
  }
  if (!/test/i.test(bucketName)) {
    throw new Error("The Tigris test bucket name must identify it as a test bucket");
  }
  if (
    required("TASKFLOW_TIGRIS_TEST_BUCKET_CONFIRMATION") !==
    requiredTestBucketConfirmation
  ) {
    throw new Error("The non-production test bucket confirmation is required");
  }

  const endpoint = required("TASKFLOW_TIGRIS_TEST_ENDPOINT");
  let parsedEndpoint: URL;
  try {
    parsedEndpoint = new URL(endpoint);
  } catch {
    throw new Error("The Tigris test endpoint must be a valid HTTPS origin");
  }
  if (
    parsedEndpoint.protocol !== "https:" ||
    parsedEndpoint.pathname !== "/" ||
    parsedEndpoint.search ||
    parsedEndpoint.hash ||
    parsedEndpoint.username ||
    parsedEndpoint.password
  ) {
    throw new Error("The Tigris test endpoint must be a valid HTTPS origin");
  }

  const region = required("TASKFLOW_TIGRIS_TEST_REGION");
  if (region !== "auto") {
    throw new Error("TASKFLOW_TIGRIS_TEST_REGION must be auto");
  }

  return {
    provider: "tigris" as const,
    bucketName,
    endpoint: parsedEndpoint.origin,
    region,
    accessKeyId: required("TASKFLOW_TIGRIS_TEST_ACCESS_KEY_ID"),
    secretAccessKey: required("TASKFLOW_TIGRIS_TEST_SECRET_ACCESS_KEY"),
  };
};

const readSuitableLocalImage = async (): Promise<ValidatedDescriptionImage> => {
  let entries: Dirent[];
  try {
    entries = readdirSync(localImageDirectory, { withFileTypes: true });
  } catch {
    throw new Error("The local image directory is unavailable");
  }

  const mimeTypes: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
  };
  const candidates = entries
    .filter((entry) => entry.isFile() && mimeTypes[path.extname(entry.name).toLowerCase()])
    .map((entry) => entry.name)
    .sort();

  for (const filename of candidates) {
    try {
      const bytes = readFileSync(path.join(localImageDirectory, filename));
      return await validateDescriptionImage({
        buffer: bytes,
        mimetype: mimeTypes[path.extname(filename).toLowerCase()]!,
        originalname: filename,
      });
    } catch {
      // Existing files are only read. Try the next candidate if one is invalid.
    }
  }

  throw new Error("No valid local JPEG, PNG, or WebP image is available");
};

const runSmokeTest = async () => {
  let stage = "Environment/configuration validation";
  let storage: TigrisImageStorage | undefined;
  let storageKey: string | undefined;
  let image: ValidatedDescriptionImage | undefined;
  let uploadAttempted = false;
  let cleanupAttempted = false;
  let deleteSucceeded: boolean | undefined;
  let absenceVerified: boolean | undefined;
  let primaryFailure: FailureSummary | undefined;
  const cleanupFailures: FailureSummary[] = [];

  try {
    const config = loadTestConfig();
    storage = new TigrisImageStorage(config);

    stage = "Local image reading";
    image = await readSuitableLocalImage();
    storageKey = `${randomUUID()}.${image.extension}`;

    stage = "Initial object existence check (HEAD)";
    if (await storage.exists(storageKey)) {
      throw new SmokeTestFailure("SmokeTestKeyCollision");
    }

    stage = "Upload (PUT)";
    uploadAttempted = true;
    await storage.store(storageKey, image.bytes);

    stage = "Post-upload existence check (HEAD)";
    if (!(await storage.exists(storageKey))) {
      throw new SmokeTestFailure("UploadedObjectNotFound");
    }

    stage = "Download (GET)";
    const downloaded = await storage.retrieve(storageKey);
    if (!downloaded) {
      throw new SmokeTestFailure("DownloadedObjectNotFound");
    }

    stage = "Byte comparison";
    if (!downloaded.equals(image.bytes)) {
      throw new SmokeTestFailure("ByteComparisonMismatch");
    }
  } catch (error) {
    primaryFailure = summarizeFailure(stage, error);
  } finally {
    if (uploadAttempted && storage && storageKey) {
      cleanupAttempted = true;

      stage = "Delete";
      try {
        await storage.delete(storageKey);
        deleteSucceeded = true;
      } catch (error) {
        deleteSucceeded = false;
        cleanupFailures.push(summarizeFailure(stage, error));
      }

      stage = "Final deletion verification (HEAD)";
      try {
        absenceVerified = !(await storage.exists(storageKey));
        if (!absenceVerified) {
          cleanupFailures.push(summarizeFailure(
            stage,
            new SmokeTestFailure("ObjectStillExistsAfterDelete"),
          ));
        }
      } catch (error) {
        absenceVerified = false;
        cleanupFailures.push(summarizeFailure(stage, error));
      }
    }
  }

  if (primaryFailure) reportFailure("Tigris smoke test failed", primaryFailure);

  for (const cleanupFailure of cleanupFailures) {
    reportFailure("Tigris cleanup failed", cleanupFailure);
  }

  if (primaryFailure || cleanupFailures.length > 0) {
    console.error(`Upload attempted: ${uploadAttempted ? "yes" : "no"}.`);
    console.error(`Cleanup attempted: ${cleanupAttempted ? "yes" : "no"}.`);
    if (cleanupAttempted) {
      console.error(`Delete operation succeeded: ${deleteSucceeded ? "yes" : "no"}.`);
    }
    console.error(
      `Object absence verified: ${absenceVerified === undefined ? "no" : absenceVerified ? "yes" : "no"}.`,
    );
    console.error(
      `Cleanup outcome: ${!cleanupAttempted ? "not attempted" : absenceVerified ? "object absent (verified)" : "absence not confirmed"}.`,
    );
    process.exitCode = 1;
    return;
  }

  console.log("Upload attempted: yes.");
  console.log("Cleanup attempted: yes; delete operation succeeded: yes.");
  console.log("Object absence verified: yes.");
  console.log(
    "Tigris smoke test passed: upload, existence check, byte comparison, deletion, and deletion verification succeeded.",
  );
};

void runSmokeTest().catch(() => {
  console.error(
    "Tigris smoke test failed at stage \"Environment/configuration validation\"; category: UnexpectedError. Upload attempted: no. Cleanup attempted: no. Object absence verified: no.",
  );
  process.exitCode = 1;
});
