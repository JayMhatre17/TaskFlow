import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/errors/api.error.js";
import { db } from "../src/prisma/db.js";
import { createInitialSetupService } from "../src/service/initial-setup.service.js";

type TestUser = {
  id: number;
  name: string;
  email: string;
  passwordHash: string;
  role: string;
  isProtectedAdmin: boolean;
  status: string;
  mustChangePassword: boolean;
  deletedAt?: string | null;
};

const input = (email = "first-admin@example.com") => ({
  name: "First Admin",
  email,
  password: "first-admin-password",
});
const bootstrapSecret = "taskflow-initial-setup-test-secret-012345";

const makeDatabase = (options: { initialUsers?: TestUser[]; failSession?: boolean } = {}) => {
  let users = [...(options.initialUsers ?? [])];
  let sessions: Array<{ id: string; userId: number; expiresAt: unknown }> = [];
  let nextId = 1;
  let lockTail = Promise.resolve();
  const events: string[] = [];

  const makeUserModel = (inTransaction: boolean) => ({
    first: async () => {
      events.push(inTransaction ? "transaction-user-check" : "precheck");
      return users[0] ?? null;
    },
    create: async (user: Omit<TestUser, "id">) => {
      const created = { ...user, id: nextId++ };
      users.push(created);
      events.push("user-create");
      return created;
    },
  });

  const fakeDatabase = {
    raw: db.raw,
    orm: { public: { User: makeUserModel(false) } },
    transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      let releaseLock: (() => void) | undefined;
      let snapshotUsers: TestUser[] | undefined;
      let snapshotSessions: typeof sessions | undefined;
      const tx = {
        execute: async () => {
          events.push("set-read-committed");
          return { affectedRows: 0 };
        },
        query: async () => {
          const previous = lockTail;
          let release!: () => void;
          lockTail = new Promise<void>((resolve) => {
            release = resolve;
          });
          await previous;
          releaseLock = release;
          snapshotUsers = [...users];
          snapshotSessions = [...sessions];
          events.push("advisory-lock");
          return [{ acquired: true }];
        },
        orm: {
          public: {
            User: makeUserModel(true),
            Session: {
              create: async (session: (typeof sessions)[number]) => {
                events.push("session-create");
                if (options.failSession) throw new Error("simulated session insert failure");
                sessions.push(session);
                return session;
              },
            },
          },
        },
      };

      try {
        return await callback(tx);
      } catch (error) {
        if (snapshotUsers) users = snapshotUsers;
        if (snapshotSessions) sessions = snapshotSessions;
        throw error;
      } finally {
        releaseLock?.();
      }
    },
  } as unknown as typeof db;

  return {
    database: fakeDatabase,
    events,
    users: () => users,
    sessions: () => sessions,
  };
};

describe("initial setup service", () => {
  it("requires setup only when there are no user rows", async () => {
    const empty = makeDatabase();
    expect(await createInitialSetupService(empty.database).isSetupRequired()).toBe(true);

    for (const retainedUser of [
      { status: "ACTIVE" },
      { status: "DEACTIVATED" },
      { status: "DELETED", deletedAt: "2026-01-01T00:00:00Z" },
    ]) {
      const database = makeDatabase({
        initialUsers: [{
          id: 1,
          name: "Existing",
          email: "existing@example.com",
          passwordHash: "hash",
          role: "USER",
          isProtectedAdmin: false,
          status: retainedUser.status,
          mustChangePassword: false,
          deletedAt: retainedUser.deletedAt,
        }],
      });
      expect(await createInitialSetupService(database.database).isSetupRequired()).toBe(false);
    }
  });

  it.each([undefined, "incorrect-bootstrap-secret"] as const)(
    "rejects a missing or incorrect bootstrap secret (%s)",
    async (providedSecret) => {
      const database = makeDatabase();
      const hashPassword = vi.fn(async () => "argon2-hash");
      const service = createInitialSetupService(
        database.database,
        hashPassword,
        bootstrapSecret,
      );

      await expect(
        service.createFirstMasterAdmin(input(), providedSecret),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(database.users()).toHaveLength(0);
      expect(database.sessions()).toHaveLength(0);
      expect(database.events).toEqual([
        "precheck",
        "set-read-committed",
        "advisory-lock",
        "transaction-user-check",
      ]);
      expect(hashPassword).not.toHaveBeenCalled();
    },
  );

  it("rejects setup when the server has no bootstrap secret configured", async () => {
    const database = makeDatabase();
    const service = createInitialSetupService(
      database.database,
      async () => "argon2-hash",
      undefined,
    );

    await expect(
      service.createFirstMasterAdmin(input(), bootstrapSecret),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(database.users()).toHaveLength(0);
    expect(database.sessions()).toHaveLength(0);
  });

  it("creates a protected active Admin with the correct secret and explicit isolation", async () => {
    const database = makeDatabase();
    const hashPassword = vi.fn(async () => "argon2-hash");
    const service = createInitialSetupService(
      database.database,
      hashPassword,
      bootstrapSecret,
    );

    const result = await service.createFirstMasterAdmin(input(), bootstrapSecret);

    expect(result.user).toMatchObject({
      id: 1,
      name: "First Admin",
      email: "first-admin@example.com",
      role: "ADMIN",
      status: "ACTIVE",
      isProtectedAdmin: true,
      mustChangePassword: false,
    });
    expect(result.user).not.toHaveProperty("passwordHash");
    expect(result.session.userId).toBe(result.user.id);
    expect(database.users()).toHaveLength(1);
    expect(database.sessions()).toHaveLength(1);
    expect(hashPassword).toHaveBeenCalledWith(input().password);
    expect(database.events).toEqual([
      "precheck",
      "set-read-committed",
      "advisory-lock",
      "transaction-user-check",
      "user-create",
      "session-create",
    ]);
  });

  it("rejects a second setup request after the first account exists", async () => {
    const database = makeDatabase();
    const service = createInitialSetupService(
      database.database,
      async () => "argon2-hash",
      bootstrapSecret,
    );

    await service.createFirstMasterAdmin(input(), bootstrapSecret);
    await expect(
      service.createFirstMasterAdmin(input("second@example.com"), bootstrapSecret),
    )
      .rejects.toMatchObject({ statusCode: 409 });
    expect(database.users()).toHaveLength(1);
    expect(database.sessions()).toHaveLength(1);
  });

  it("rejects the valid secret when any existing user row is present", async () => {
    const database = makeDatabase({
      initialUsers: [{
        id: 9,
        name: "Retained user",
        email: "retained@example.com",
        passwordHash: "hash",
        role: "USER",
        isProtectedAdmin: false,
        status: "DEACTIVATED",
        mustChangePassword: false,
        deletedAt: "2026-01-01T00:00:00Z",
      }],
    });
    const service = createInitialSetupService(
      database.database,
      async () => "argon2-hash",
      bootstrapSecret,
    );

    await expect(
      service.createFirstMasterAdmin(input("other@example.com"), bootstrapSecret),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(database.users()).toHaveLength(1);
    expect(database.sessions()).toHaveLength(0);
    expect(database.events).toEqual(["precheck"]);
  });

  it("serializes concurrent requests with different emails so only one can create a user", async () => {
    const database = makeDatabase();
    const service = createInitialSetupService(
      database.database,
      async (password) => `hash:${password}`,
      bootstrapSecret,
    );

    const results = await Promise.allSettled([
      service.createFirstMasterAdmin(input("first@example.com"), bootstrapSecret),
      service.createFirstMasterAdmin(input("second@example.com"), bootstrapSecret),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect(rejected?.status === "rejected" && rejected.reason).toBeInstanceOf(ApiError);
    expect(database.users()).toHaveLength(1);
    expect(database.sessions()).toHaveLength(1);
  });

  it("rolls back the user when session creation fails", async () => {
    const database = makeDatabase({ failSession: true });
    const service = createInitialSetupService(
      database.database,
      async () => "argon2-hash",
      bootstrapSecret,
    );

    await expect(
      service.createFirstMasterAdmin(input(), bootstrapSecret),
    ).rejects.toThrow("simulated session insert failure");
    expect(database.users()).toHaveLength(0);
    expect(database.sessions()).toHaveLength(0);
  });
});
