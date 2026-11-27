import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

const mocks = vi.hoisted(() => ({
  userFirst: vi.fn(),
  getSessionById: vi.fn(),
  isSessionExpired: vi.fn(),
  createDraft: vi.fn(),
  getDraft: vi.fn(),
}));

vi.mock("../src/prisma/db.js", () => ({
  db: {
    raw: {
      sql: vi.fn(() => ({
        affectedCount: vi.fn(() => ({
          build: vi.fn(() => "setup-isolation-plan"),
        })),
        returnsRow: vi.fn(() => ({
          build: vi.fn(() => "setup-lock-plan"),
        })),
      })),
    },
    orm: {
      public: {
        User: {
          where: vi.fn(() => ({ first: mocks.userFirst })),
        },
      },
    },
  },
}));

vi.mock("../src/service/session.service.js", () => ({
  getSessionById: mocks.getSessionById,
  isSessionExpired: mocks.isSessionExpired,
}));

vi.mock("../src/service/descriptionImage.service.js", () => ({
  createDescriptionImageDraft: mocks.createDraft,
  getDescriptionImageDraft: mocks.getDraft,
}));

import app from "../src/app.js";

const png = Buffer.from("89504e470d0a1a0a", "hex");
const ownerId = 21;
const privateStorageKey = "cda28172-bcb7-4d92-9de5-a7cb51dd8b05.png";

describe("description image routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSessionById.mockResolvedValue({ userId: ownerId });
    mocks.isSessionExpired.mockReturnValue(false);
    mocks.userFirst.mockImplementation(async () => ({
      id: ownerId,
      name: "Image Uploader",
      email: "uploader@example.com",
      role: "USER",
      status: "ACTIVE",
      isProtectedAdmin: false,
      mustChangePassword: false,
    }));
    mocks.createDraft.mockResolvedValue({
      id: 53,
      state: "DRAFT",
      target: "PROJECT",
      storageKey: privateStorageKey,
      uploadedById: ownerId,
      mimeType: "image/png",
      sizeBytes: png.byteLength,
    });
    mocks.getDraft.mockResolvedValue({
      bytes: png,
      mimeType: "image/png",
      sizeBytes: png.byteLength,
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it("requires authentication for upload and retrieval", async () => {
    const upload = await request(app)
      .post("/api/description-images/project/71")
      .attach("image", png, { filename: "test.png", contentType: "image/png" });
    const retrieval = await request(app).get("/api/description-images/53");

    expect(upload.status).toBe(401);
    expect(retrieval.status).toBe(401);
    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(mocks.getDraft).not.toHaveBeenCalled();
  });

  it("uploads one image using authenticated identity and returns no storage details", async () => {
    const response = await request(app)
      .post("/api/description-images/project/71")
      .set("Cookie", "taskflow_session=valid-session")
      .attach("image", png, { filename: "test.png", contentType: "image/png" });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      image: {
        id: 53,
        url: "/api/description-images/53",
        mimeType: "image/png",
        sizeBytes: png.byteLength,
      },
    });
    expect(mocks.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({ originalname: "test.png", mimetype: "image/png" }),
      { target: "PROJECT", projectId: 71 },
      ownerId,
    );
    expect(JSON.stringify(response.body)).not.toContain(privateStorageKey);
  });

  it("passes Task context from the route without accepting a Project ID from the client", async () => {
    const response = await request(app)
      .post("/api/description-images/task/91")
      .set("Cookie", "taskflow_session=valid-session")
      .attach("image", png, { filename: "test.png", contentType: "image/png" });
    expect(response.status).toBe(201);
    expect(mocks.createDraft).toHaveBeenCalledWith(
      expect.objectContaining({ originalname: "test.png" }),
      { target: "TASK", taskId: 91 },
      ownerId,
    );
  });

  it("rejects client-supplied ownership and lifecycle fields", async () => {
    const response = await request(app)
      .post("/api/description-images/task/99")
      .set("Cookie", "taskflow_session=valid-session")
      .attach("image", png, { filename: "test.png", contentType: "image/png" })
      .field("uploadedById", "999");

    expect(response.status).toBe(400);
    expect(mocks.createDraft).not.toHaveBeenCalled();
  });

  it("rejects unsupported target and unexpected file field", async () => {
    const invalidTarget = await request(app)
      .post("/api/description-images/comment/99")
      .set("Cookie", "taskflow_session=valid-session")
      .attach("image", png, { filename: "test.png", contentType: "image/png" });
    const invalidField = await request(app)
      .post("/api/description-images/task/99")
      .set("Cookie", "taskflow_session=valid-session")
      .attach("file", png, { filename: "test.png", contentType: "image/png" });

    expect(invalidTarget.status).toBe(404);
    expect(invalidField.status).toBe(400);
    expect(mocks.createDraft).not.toHaveBeenCalled();
  });

  it("requires a valid Project or Task ID in the upload context", async () => {
    const response = await request(app)
      .post("/api/description-images/project/not-an-id")
      .set("Cookie", "taskflow_session=valid-session")
      .attach("image", png, { filename: "test.png", contentType: "image/png" });
    expect(response.status).toBe(400);
    expect(mocks.createDraft).not.toHaveBeenCalled();
  });

  it("returns 413 when the upload exceeds 5 MiB", async () => {
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1);
    Buffer.from("89504e470d0a1a0a", "hex").copy(oversized);
    const response = await request(app)
      .post("/api/description-images/task/99")
      .set("Cookie", "taskflow_session=valid-session")
      .attach("image", oversized, { filename: "large.png", contentType: "image/png" });

    expect(response.status).toBe(413);
    expect(mocks.createDraft).not.toHaveBeenCalled();
  });

  it("serves an owner's draft image inline with private response headers", async () => {
    const response = await request(app)
      .get("/api/description-images/53")
      .set("Cookie", "taskflow_session=valid-session");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("image/png");
    expect(response.headers["content-disposition"]).toBe("inline");
    expect(response.headers["cache-control"]).toBe("private, no-store");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.body).toEqual(png);
    expect(mocks.getDraft).toHaveBeenCalledWith(53, ownerId);
    expect(JSON.stringify(response.headers)).not.toContain(privateStorageKey);
  });

  it("rejects malformed image IDs without invoking storage retrieval", async () => {
    const response = await request(app)
      .get("/api/description-images/not-an-id")
      .set("Cookie", "taskflow_session=valid-session");

    expect(response.status).toBe(400);
    expect(mocks.getDraft).not.toHaveBeenCalled();
  });
});
