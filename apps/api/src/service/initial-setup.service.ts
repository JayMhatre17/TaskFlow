import { createHash, timingSafeEqual } from "node:crypto";
import { ApiError } from "../errors/api.error.js";
import { apiRuntimeConfig } from "../config/api-runtime-config.js";
import { db } from "../prisma/db.js";
import { buildSessionRecord } from "./session.service.js";
import { hashpassword } from "../utils/password.js";

const SETUP_LOCK_CLASS = 1414679365;
const SETUP_LOCK_ID = 1;

// Prisma RC.11 exposes transaction-scoped execute/query plans, but its
// transaction(fn) API has no isolation-level option. SET TRANSACTION is issued
// as the first statement in the callback, before any snapshot-taking query.
const setReadCommittedIsolation = db.raw.sql`
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED
`.affectedCount().build();

// The query plan is executed through tx.query below, so the advisory lock is
// held by the same PostgreSQL transaction that creates the user and session.
const acquireInitialSetupLock = db.raw.sql`
  SELECT pg_advisory_xact_lock(${SETUP_LOCK_CLASS}, ${SETUP_LOCK_ID}) IS NULL AS acquired
`.returnsRow({ acquired: "pg/bool@1" }).build();

type SetupDatabase = typeof db;

const matchesBootstrapSecret = (
  providedSecret: string | undefined,
  configuredSecret: string | undefined,
) => {
  // Hash both inputs to fixed-size buffers before timingSafeEqual, which
  // requires equal lengths. Missing values still take the comparison path.
  const providedDigest = createHash("sha256")
    .update(providedSecret ?? "", "utf8")
    .digest();
  const configuredDigest = createHash("sha256")
    .update(configuredSecret ?? "", "utf8")
    .digest();
  const matches = timingSafeEqual(providedDigest, configuredDigest);

  return Boolean(providedSecret && configuredSecret) && matches;
};

export const createInitialSetupService = (
  database: SetupDatabase = db,
  hashPassword: typeof hashpassword = hashpassword,
  configuredSecret: string | undefined = apiRuntimeConfig.initialSetupSecret,
) => ({
  async isSetupRequired() {
    // Deliberately includes inactive and soft-deleted rows. A query error is
    // allowed to propagate so callers fail closed rather than enabling setup.
    return !(await database.orm.public.User.first());
  },

  async createFirstMasterAdmin(input: {
    name: string;
    email: string;
    password: string;
  }, providedSecret?: string) {
    // Fast rejection after setup; this check is not the concurrency guard.
    if (await database.orm.public.User.first()) {
      throw new ApiError(409, "Initial setup is no longer available");
    }

    return database.transaction(async (tx) => {
      await tx.execute(setReadCommittedIsolation);
      await tx.query(acquireInitialSetupLock);

      // Recheck only after taking the transaction-scoped lock. Every setup
      // request uses the same lock key, including requests from other workers.
      if (await tx.orm.public.User.first()) {
        throw new ApiError(409, "Initial setup is no longer available");
      }

      if (!matchesBootstrapSecret(providedSecret, configuredSecret)) {
        throw new ApiError(403, "Initial setup authorization failed");
      }

      const passwordHash = await hashPassword(input.password);

      const user = await tx.orm.public.User.create({
        name: input.name,
        email: input.email,
        passwordHash,
        role: "ADMIN",
        isProtectedAdmin: true,
        status: "ACTIVE",
        mustChangePassword: false,
      });
      const session = await tx.orm.public.Session.create(
        buildSessionRecord(user.id),
      );

      const { passwordHash: _passwordHash, ...safeUser } = user;
      return { user: safeUser, session };
    });
  },
});

const initialSetupService = createInitialSetupService();

export const isInitialSetupRequired = () =>
  initialSetupService.isSetupRequired();

export const createFirstMasterAdmin = (input: {
  name: string;
  email: string;
  password: string;
}, providedSecret?: string) =>
  initialSetupService.createFirstMasterAdmin(input, providedSecret);
