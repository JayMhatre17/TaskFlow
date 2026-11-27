import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/errors/api.error.js";

const setupMocks = vi.hoisted(() => ({
  isInitialSetupRequired: vi.fn(),
  createFirstMasterAdmin: vi.fn(),
}));
const bootstrapSecret = "taskflow-initial-setup-test-secret-012345";

vi.mock("../src/service/initial-setup.service.js", () => setupMocks);

import app from "../src/app.js";

describe("initial setup routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns only setupRequired and disables caching", async () => {
    setupMocks.isInitialSetupRequired.mockResolvedValue(true);

    const response = await request(app).get("/api/auth/setup-status");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ setupRequired: true });
    expect(JSON.stringify(response.body)).not.toContain(bootstrapSecret);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.headers.pragma).toBe("no-cache");
  });

  it("fails closed when setup-status cannot read the database", async () => {
    setupMocks.isInitialSetupRequired.mockRejectedValue(new Error("database unavailable"));

    const response = await request(app).get("/api/auth/setup-status");

    expect(response.status).toBe(503);
    expect(response.body).not.toHaveProperty("setupRequired");
    expect(response.body.message).toBe("Setup status is temporarily unavailable");
  });

  it("creates setup with a normal session cookie and a safe user response", async () => {
    setupMocks.createFirstMasterAdmin.mockResolvedValue({
      user: {
        id: 22,
        name: "First Admin",
        email: "first@example.com",
        role: "ADMIN",
        isProtectedAdmin: true,
        mustChangePassword: false,
        passwordHash: "must-not-be-returned",
      },
      session: { id: "session-secret", userId: 22 },
    });

    const response = await request(app)
      .post("/api/auth/initial-setup")
      .set("x-taskflow-initial-setup-secret", bootstrapSecret)
      .send({
        name: "First Admin",
        email: "FIRST@example.com",
        password: "first-admin-password",
      });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      message: "Initial setup complete",
      user: {
        id: 22,
        name: "First Admin",
        email: "first@example.com",
        role: "ADMIN",
        isProtectedAdmin: true,
        mustChangePassword: false,
      },
    });
    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
    expect(JSON.stringify(response.body)).not.toContain("session-secret");
    expect(JSON.stringify(response.body)).not.toContain(bootstrapSecret);
    expect(response.headers["set-cookie"]?.[0]).toContain("taskflow_session=");
    expect(response.headers["set-cookie"]?.[0]).toContain("HttpOnly");
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(setupMocks.createFirstMasterAdmin).toHaveBeenCalledWith({
      name: "First Admin",
      email: "first@example.com",
      password: "first-admin-password",
    }, bootstrapSecret);
  });

  it("rejects client-supplied privilege fields", async () => {
    const response = await request(app).post("/api/auth/initial-setup").send({
      name: "First Admin",
      email: "first@example.com",
      password: "first-admin-password",
      role: "USER",
      isProtectedAdmin: false,
    });

    expect(response.status).toBe(400);
    expect(setupMocks.createFirstMasterAdmin).not.toHaveBeenCalled();
  });

  it("passes a missing bootstrap header as unauthorized and does not set a cookie", async () => {
    setupMocks.createFirstMasterAdmin.mockRejectedValue(
      new ApiError(403, "Initial setup authorization failed"),
    );

    const response = await request(app).post("/api/auth/initial-setup").send({
      name: "First Admin",
      email: "first@example.com",
      password: "first-admin-password",
    });

    expect(response.status).toBe(403);
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(setupMocks.createFirstMasterAdmin).toHaveBeenCalledWith(
      {
        name: "First Admin",
        email: "first@example.com",
        password: "first-admin-password",
      },
      undefined,
    );
  });

  it("returns a safe unavailable response when another request wins setup", async () => {
    setupMocks.createFirstMasterAdmin.mockRejectedValue(
      new ApiError(409, "Initial setup is no longer available"),
    );

    const response = await request(app)
      .post("/api/auth/initial-setup")
      .set("x-taskflow-initial-setup-secret", bootstrapSecret)
      .send({
        name: "Second Admin",
        email: "second@example.com",
        password: "second-admin-password",
      });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ message: "Initial setup is no longer available" });
  });
});
