import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Temporal } from "@js-temporal/polyfill";
import sharp from "sharp";
import { ApiError } from "../src/errors/api.error.js";
import { MAX_DESCRIPTION_IMAGE_BYTES } from "../src/schema/descriptionImage.schema.js";
import {
  createDescriptionImageDraft,
  getDescriptionImageDraft,
  type CreateDraftInput,
  type DescriptionImageRecord,
  type DescriptionImageRepository,
} from "../src/service/descriptionImage.service.js";
import type { ImageStorage } from "../src/storage/image-storage.js";

let png: Buffer;
const fixedNow = Temporal.Instant.from("2026-11-20T00:00:00Z");

const uploadFile = () => ({
  buffer: png,
  mimetype: "image/png",
  originalname: "../../private.png",
}) as Express.Multer.File;

const makeRecord = (
  values: Partial<DescriptionImageRecord> = {},
): DescriptionImageRecord =>
  ({
    id: 41,
    target: "PROJECT",
    state: "DRAFT",
    storageKey: "cda28172-bcb7-4d92-9de5-a7cb51dd8b05.png",
    projectId: null,
    taskId: null,
    draftProjectId: 2,
    draftTaskId: null,
    uploadedById: 7,
    originalFilename: "private.png",
    mimeType: "image/png",
    sizeBytes: png.byteLength,
    createdAt: "2026-11-20T00:00:00Z",
    draftExpiresAt: "2026-11-27T00:00:00Z",
    orphanedAt: null,
    ...values,
  }) as DescriptionImageRecord;

const makeStorage = (): ImageStorage => ({
  store: vi.fn().mockResolvedValue(undefined),
  retrieve: vi.fn().mockResolvedValue(png),
  delete: vi.fn().mockResolvedValue(undefined),
  exists: vi.fn().mockResolvedValue(true),
});

const makeRepository = (
  overrides: Partial<DescriptionImageRepository> = {},
): DescriptionImageRepository => ({
  createDraft: vi.fn(async (input: CreateDraftInput) =>
    makeRecord(input as Partial<DescriptionImageRecord>),
  ),
  findById: vi.fn(async () => makeRecord()),
  findProject: vi.fn(async (id: number) => ({ id, ownerId: 7, deletedAt: null })),
  findTask: vi.fn(async (id: number) => ({ id, projectId: 2, deletedAt: null })),
  getProjectRole: vi.fn(async () => "OWNER" as const),
  ...overrides,
});

beforeAll(async () => {
  png = await sharp({
    create: { width: 1, height: 1, channels: 3, background: { r: 20, g: 40, b: 60 } },
  }).png().toBuffer();
});

afterEach(() => vi.restoreAllMocks());

const makePng = (width = 1, height = 1) =>
  sharp({
    create: { width, height, channels: 3, background: { r: 20, g: 40, b: 60 } },
  }).png().toBuffer();

const makeEncodedImage = (format: "jpeg" | "webp") => {
  const image = sharp({
    create: { width: 1, height: 1, channels: 3, background: { r: 20, g: 40, b: 60 } },
  });
  return format === "jpeg" ? image.jpeg().toBuffer() : image.webp().toBuffer();
};

describe("description image draft service", () => {
  it("stores an image before creating uploader-owned unattached draft metadata", async () => {
    const storage = makeStorage();
    const repository = makeRepository({
      findTask: vi.fn(async () => ({ id: 88, projectId: 9, deletedAt: null })),
      getProjectRole: vi.fn(async () => "MEMBER" as const),
    });
    const result = await createDescriptionImageDraft(
      uploadFile(),
      { target: "TASK", taskId: 88 },
      7,
      { storage, repository },
    );

    expect(storage.store).toHaveBeenCalledOnce();
    const storageKey = vi.mocked(storage.store).mock.calls[0][0];
    expect(storageKey).toMatch(/^[0-9a-f-]{36}\.png$/i);
    expect(storageKey).not.toContain("private");
    expect(repository.createDraft).toHaveBeenCalledOnce();
    const input = vi.mocked(repository.createDraft).mock.calls[0][0];
    expect(input).toMatchObject({
      target: "TASK",
      state: "DRAFT",
      storageKey,
      projectId: null,
      taskId: null,
      draftProjectId: 9,
      draftTaskId: 88,
      uploadedById: 7,
      originalFilename: ".._.._private.png",
      mimeType: "image/png",
      sizeBytes: png.byteLength,
      orphanedAt: null,
    });
    expect(Date.parse(input.draftExpiresAt)).toBeGreaterThan(Date.now() + 6 * 24 * 60 * 60 * 1000);
    expect(Date.parse(input.draftExpiresAt)).toBeLessThan(Date.now() + 8 * 24 * 60 * 60 * 1000);
    expect(result.storageKey).toBe(storageKey);
  });

  it("requires Project ownership and derives Task draft context from the Task", async () => {
    const storage = makeStorage();
    const projectMemberRepo = makeRepository({
      getProjectRole: vi.fn(async () => "MEMBER" as const),
    });
    await expect(createDescriptionImageDraft(
      uploadFile(), { target: "PROJECT", projectId: 2 }, 7,
      { storage, repository: projectMemberRepo },
    )).rejects.toMatchObject({ statusCode: 404 });
    expect(storage.store).not.toHaveBeenCalled();
    expect(projectMemberRepo.createDraft).not.toHaveBeenCalled();

    const taskRepo = makeRepository({
      findTask: vi.fn(async () => ({ id: 88, projectId: 9, deletedAt: null })),
      getProjectRole: vi.fn(async () => "MEMBER" as const),
    });
    await createDescriptionImageDraft(
      uploadFile(), { target: "TASK", taskId: 88 }, 7,
      { storage, repository: taskRepo },
    );
    expect(taskRepo.createDraft).toHaveBeenCalledWith(expect.objectContaining({
      target: "TASK", draftProjectId: 9, draftTaskId: 88,
    }));
  });

  it("does not create metadata if storage upload fails", async () => {
    const storage = makeStorage();
    vi.mocked(storage.store).mockRejectedValue(new Error("private provider detail"));
    const repository = makeRepository();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(
      createDescriptionImageDraft(uploadFile(), { target: "PROJECT", projectId: 2 }, 7, { storage, repository }),
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(repository.createDraft).not.toHaveBeenCalled();
    expect(storage.delete).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain("private provider detail");
  });

  it("deletes the stored object when metadata creation fails", async () => {
    const storage = makeStorage();
    const repository = makeRepository({
      createDraft: vi.fn().mockRejectedValue(new Error("private database detail")),
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(
      createDescriptionImageDraft(uploadFile(), { target: "PROJECT", projectId: 2 }, 7, { storage, repository }),
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(storage.store).toHaveBeenCalledOnce();
    expect(storage.delete).toHaveBeenCalledWith(vi.mocked(storage.store).mock.calls[0][0]);
    expect(JSON.stringify(log.mock.calls)).not.toContain("private database detail");
  });

  it("reports and safely logs cleanup failure without exposing provider details", async () => {
    const storage = makeStorage();
    vi.mocked(storage.delete).mockRejectedValue(new Error("secret endpoint detail"));
    const repository = makeRepository({
      createDraft: vi.fn().mockRejectedValue(new Error("persistence failed")),
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(
      createDescriptionImageDraft(uploadFile(), { target: "PROJECT", projectId: 2 }, 7, { storage, repository }),
    ).rejects.toMatchObject({ statusCode: 500 });
    expect(log).toHaveBeenCalledWith(
      "Failed to clean up an unpersisted description image",
      expect.objectContaining({ errorType: "Error", reason: "metadata failure" }),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret endpoint detail");
  });

  it("returns image bytes only to the owning uploader for an active draft", async () => {
    const storage = makeStorage();
    const repository = makeRepository();
    const result = await getDescriptionImageDraft(41, 7, {
      storage,
      repository,
      now: () => fixedNow,
    });
    expect(result).toEqual({ bytes: png, mimeType: "image/png", sizeBytes: png.byteLength });
    expect(storage.retrieve).toHaveBeenCalledWith(makeRecord().storageKey);
  });

  it("serves attached images only through active Project/Task access", async () => {
    const attached = makeRecord({ state: "ATTACHED", projectId: 2, draftProjectId: null, draftExpiresAt: null });
    const repository = makeRepository({
      findById: vi.fn(async () => attached),
      getProjectRole: vi.fn(async () => "MEMBER" as const),
    });
    const result = await getDescriptionImageDraft(41, 8, { storage: makeStorage(), repository });
    expect(result.mimeType).toBe("image/png");

    const deniedStorage = makeStorage();
    const deniedRepository = makeRepository({
      findById: vi.fn(async () => attached),
      getProjectRole: vi.fn(async () => null),
    });
    await expect(getDescriptionImageDraft(41, 8, { storage: deniedStorage, repository: deniedRepository }))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(deniedStorage.retrieve).not.toHaveBeenCalled();

    const taskAttached = makeRecord({
      target: "TASK", state: "ATTACHED", projectId: null, taskId: 91,
      draftProjectId: null, draftTaskId: null, draftExpiresAt: null,
    });
    const taskRepository = makeRepository({
      findById: vi.fn(async () => taskAttached),
      findTask: vi.fn(async () => ({ id: 91, projectId: 2, deletedAt: null })),
      getProjectRole: vi.fn(async () => "MEMBER" as const),
    });
    const taskStorage = makeStorage();
    await getDescriptionImageDraft(41, 8, { storage: taskStorage, repository: taskRepository });
    expect(taskRepository.findTask).toHaveBeenCalledWith(91);
    expect(taskStorage.retrieve).toHaveBeenCalledOnce();
  });

  it("keeps orphaned image retrieval uploader-only and context-scoped", async () => {
    const orphaned = makeRecord({
      state: "ORPHANED", projectId: 2, draftProjectId: null,
      draftExpiresAt: null, orphanedAt: "2026-11-19T00:00:00Z",
    });
    const repository = makeRepository({ findById: vi.fn(async () => orphaned) });
    await expect(getDescriptionImageDraft(41, 8, { storage: makeStorage(), repository }))
      .rejects.toMatchObject({ statusCode: 404 });
  });

  it("allows a draft with an expiry later than the current instant", async () => {
    const repository = makeRepository({
      findById: vi.fn(async () =>
        makeRecord({ draftExpiresAt: "2026-11-20T00:00:00.000000001Z" }),
      ),
    });
    const result = await getDescriptionImageDraft(41, 7, {
      storage: makeStorage(),
      repository,
      now: () => fixedNow,
    });
    expect(result.mimeType).toBe("image/png");
  });

  it.each([
    ["exactly at the current time", "2026-11-20T00:00:00Z"],
    ["in the past", "2026-11-19T23:59:59.999999999Z"],
  ])("rejects a draft expiring %s", async (_description, draftExpiresAt) => {
    const storage = makeStorage();
    const repository = makeRepository({
      findById: vi.fn(async () => makeRecord({ draftExpiresAt })),
    });
    await expect(
      getDescriptionImageDraft(41, 7, {
        storage,
        repository,
        now: () => fixedNow,
      }),
    ).rejects.toMatchObject({ statusCode: 404, message: "Description image not found" });
    expect(storage.retrieve).not.toHaveBeenCalled();
  });

  it.each([
    ["another uploader", { uploadedById: 8 }],
    ["a non-draft image", { state: "ATTACHED" as const }],
  ])("does not retrieve %s images", async (_description, values) => {
    const storage = makeStorage();
    const repository = makeRepository({
      findById: vi.fn(async () => makeRecord(values)),
    });
    await expect(
      getDescriptionImageDraft(41, 7, { storage, repository }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(storage.retrieve).not.toHaveBeenCalled();
  });

  it("handles missing metadata and missing storage objects as not found", async () => {
    const storage = makeStorage();
    const repository = makeRepository({ findById: vi.fn().mockResolvedValue(null) });
    await expect(getDescriptionImageDraft(99, 7, { storage, repository, now: () => fixedNow })).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(storage.retrieve).not.toHaveBeenCalled();

    const existing = makeRepository();
    vi.mocked(storage.retrieve).mockResolvedValueOnce(null);
    await expect(getDescriptionImageDraft(41, 7, { storage, repository: existing, now: () => fixedNow })).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("rejects corrupted stored bytes and maps provider errors safely", async () => {
    const storage = makeStorage();
    const repository = makeRepository();
    vi.mocked(storage.retrieve).mockResolvedValueOnce(Buffer.from("not an image"));
    await expect(getDescriptionImageDraft(41, 7, { storage, repository, now: () => fixedNow })).rejects.toMatchObject({
      statusCode: 500,
    });

    vi.mocked(storage.retrieve).mockRejectedValueOnce(new Error("secret provider detail"));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(getDescriptionImageDraft(41, 7, { storage, repository, now: () => fixedNow })).rejects.toMatchObject({
      statusCode: 502,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret provider detail");
  });

  it("rejects invalid image files before storage or metadata side effects", async () => {
    const storage = makeStorage();
    const repository = makeRepository();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pngBytes = await makePng();
    const corruptPng = Buffer.from(pngBytes);
    corruptPng[Math.floor(corruptPng.byteLength / 2)] ^= 0xff;
    const jpegBytes = await makeEncodedImage("jpeg");
    const webpBytes = await makeEncodedImage("webp");
    const tooWide = await makePng(8_001, 1);
    const tooTall = await makePng(1, 8_001);
    const tooManyPixels = await makePng(4_001, 4_000);
    const oversized = Buffer.alloc(MAX_DESCRIPTION_IMAGE_BYTES + 1);
    const invalidFiles = [
      { buffer: Buffer.alloc(0), mimetype: "image/png" },
      { buffer: Buffer.from("<svg></svg>"), mimetype: "image/svg+xml" },
      { buffer: Buffer.from("not an image"), mimetype: "image/png" },
      { buffer: pngBytes.subarray(0, pngBytes.length - 4), mimetype: "image/png" },
      { buffer: jpegBytes.subarray(0, jpegBytes.length - 4), mimetype: "image/jpeg" },
      { buffer: webpBytes.subarray(0, webpBytes.length - 4), mimetype: "image/webp" },
      { buffer: corruptPng, mimetype: "image/png" },
      { buffer: pngBytes, mimetype: "image/jpeg" },
      { buffer: oversized, mimetype: "image/png" },
      { buffer: tooWide, mimetype: "image/png" },
      { buffer: tooTall, mimetype: "image/png" },
      { buffer: tooManyPixels, mimetype: "image/png" },
    ];

    for (const invalid of invalidFiles) {
      await expect(
        createDescriptionImageDraft(
          { ...uploadFile(), ...invalid },
          { target: "PROJECT", projectId: 2 },
          7,
          { storage, repository },
        ),
      ).rejects.toBeInstanceOf(ApiError);
    }
    expect(storage.store).not.toHaveBeenCalled();
    expect(repository.createDraft).not.toHaveBeenCalled();
  });
});
