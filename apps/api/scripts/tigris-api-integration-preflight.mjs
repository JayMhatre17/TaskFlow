import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const environmentPath = path.join(apiRoot, ".env.tigris.test");
const expectedBucket = "taskflow-test-uploads";
const expectedScopeConfirmation =
  "I_CONFIRM_TIGRIS_TEST_KEY_IS_RESTRICTED_TO_taskflow-test-uploads";

const safeFailure = (message) => {
  console.error(message);
  process.exitCode = 1;
};

const isLoopbackHost = (hostname) =>
  ["localhost", "127.0.0.1", "::1", "[::1]"].includes(
    hostname.toLowerCase(),
  );

let db;

try {
  const values = parse(await readFile(environmentPath, "utf8"));
  const requiredNames = [
    "DATABASE_URL",
    "TASKFLOW_TIGRIS_TEST_ACCESS_KEY_ID",
    "TASKFLOW_TIGRIS_TEST_SECRET_ACCESS_KEY",
    "TASKFLOW_TIGRIS_ACCESS_KEY_ID",
    "TASKFLOW_TIGRIS_SECRET_ACCESS_KEY",
  ];
  if (requiredNames.some((name) => !values[name]?.trim())) {
    throw new Error("required test configuration is missing");
  }

  let databaseUrl;
  try {
    databaseUrl = new URL(values.DATABASE_URL);
  } catch {
    throw new Error("test database URL is invalid");
  }
  if (
    !["postgres:", "postgresql:"].includes(databaseUrl.protocol) ||
    decodeURIComponent(databaseUrl.pathname.slice(1)) !== "taskflow_test" ||
    !isLoopbackHost(databaseUrl.hostname)
  ) {
    throw new Error("test database target is not the approved local taskflow_test database");
  }

  let endpoint;
  try {
    endpoint = new URL(values.TASKFLOW_TIGRIS_ENDPOINT);
  } catch {
    throw new Error("Tigris endpoint is invalid");
  }
  const testEndpoint = new URL(values.TASKFLOW_TIGRIS_TEST_ENDPOINT);
  if (
    values.NODE_ENV !== "development" ||
    values.TASKFLOW_STORAGE_PROVIDER !== "tigris" ||
    values.TASKFLOW_TIGRIS_BUCKET_NAME !== expectedBucket ||
    endpoint.origin !== "https://t3.storage.dev" ||
    endpoint.origin !== testEndpoint.origin ||
    values.TASKFLOW_TIGRIS_REGION !== "auto" ||
    values.TASKFLOW_TIGRIS_REGION !== values.TASKFLOW_TIGRIS_TEST_REGION ||
    values.TASKFLOW_TIGRIS_BUCKET_NAME !== values.TASKFLOW_TIGRIS_TEST_BUCKET_NAME ||
    values.TASKFLOW_TIGRIS_ACCESS_KEY_ID !== values.TASKFLOW_TIGRIS_TEST_ACCESS_KEY_ID ||
    values.TASKFLOW_TIGRIS_SECRET_ACCESS_KEY !== values.TASKFLOW_TIGRIS_TEST_SECRET_ACCESS_KEY ||
    values.TASKFLOW_TIGRIS_TEST_BUCKET_CONFIRMATION !==
      "I_CONFIRM_THIS_IS_A_NON_PRODUCTION_TEST_BUCKET"
  ) {
    throw new Error("Tigris test configuration does not match the approved test target");
  }

  // Override inherited process values only inside this preflight child process.
  Object.assign(process.env, values);
  process.env.DOTENV_CONFIG_PATH = ".env.tigris.test";

  const { db: databaseClient } = await import("../dist/prisma/db.js");
  db = databaseClient;

  const identityPlan = db.raw.sql`SELECT current_database()::text AS database_name`
    .returnsRow({ database_name: "pg/text@1" })
    .build();
  const identityRows = await db.runtime().query(identityPlan);
  if (
    identityRows.length !== 1 ||
    identityRows[0]?.database_name !== "taskflow_test"
  ) {
    throw new Error("live database identity did not match taskflow_test");
  }

  const descriptionImages = await db.orm.public.DescriptionImage.aggregate(
    (aggregate) => ({ total: aggregate.count() }),
  );
  const commentAttachments = await db.orm.public.TaskCommentAttachment.aggregate(
    (aggregate) => ({ total: aggregate.count() }),
  );

  const credentialScopeConfirmed =
    values.TASKFLOW_TIGRIS_TEST_CREDENTIAL_SCOPE_CONFIRMATION ===
    expectedScopeConfirmation;

  console.log(JSON.stringify({
    database: identityRows[0].database_name,
    descriptionImageCount: descriptionImages.total,
    taskCommentAttachmentCount: commentAttachments.total,
    bucket: expectedBucket,
    endpoint: endpoint.origin,
    region: values.TASKFLOW_TIGRIS_REGION,
    credentialScope: credentialScopeConfirmed
      ? "operator attestation present; provider policy not independently verifiable"
      : "UNVERIFIED; check provider key permissions before API start",
    apiStartAllowed: credentialScopeConfirmed,
  }));

  if (!credentialScopeConfirmed) process.exitCode = 1;
} catch {
  safeFailure("Tigris API preflight failed closed; no API was started.");
} finally {
  if (db) {
    try {
      await db.close();
    } catch {
      safeFailure("Preflight database client could not be closed cleanly.");
    }
  }
}
