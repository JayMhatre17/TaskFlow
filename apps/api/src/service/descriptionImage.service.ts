import { randomUUID } from "node:crypto";
import { Temporal } from "@js-temporal/polyfill";
import { ApiError } from "../errors/api.error.js";
import { db } from "../prisma/db.js";
import { getProjectAccess } from "./projectAccess.service.js";
import {
  DESCRIPTION_IMAGE_DRAFT_TTL_DAYS,
  validateDescriptionImage,
  type DescriptionImageTarget,
  type ValidatedDescriptionImage,
} from "../schema/descriptionImage.schema.js";
import type { ImageStorage } from "../storage/image-storage.js";
import { getTaskCommentImageStorage } from "../storage/image-storage-provider.js";

export type DescriptionImageRecord = Awaited<
  ReturnType<typeof db.orm.public.DescriptionImage.all>
>[number];

export type CreateDraftInput = {
  target: DescriptionImageTarget;
  state: "DRAFT";
  storageKey: string;
  projectId: null;
  taskId: null;
  draftProjectId: number;
  draftTaskId: number | null;
  uploadedById: number;
  originalFilename: string;
  mimeType: ValidatedDescriptionImage["mimeType"];
  sizeBytes: number;
  draftExpiresAt: string;
  orphanedAt: null;
};

export type DescriptionImageRepository = {
  createDraft: (input: CreateDraftInput) => Promise<DescriptionImageRecord>;
  findById: (id: number) => Promise<DescriptionImageRecord | null>;
  findProject: (id: number) => Promise<{ id: number; ownerId: number; deletedAt: string | null } | null>;
  findTask: (id: number) => Promise<{ id: number; projectId: number; deletedAt: string | null } | null>;
  getProjectRole: (projectId: number, userId: number) => Promise<"OWNER" | "MEMBER" | null>;
};

export type DescriptionImageServiceDependencies = {
  storage?: ImageStorage;
  repository?: DescriptionImageRepository;
  now?: () => Temporal.Instant;
  authorizeUpload?: (
    context: { target: DescriptionImageTarget; projectId?: number; taskId?: number },
    uploaderId: number,
    repository: DescriptionImageRepository,
  ) => Promise<{ draftProjectId: number; draftTaskId: number | null }>;
};

const databaseRepository: DescriptionImageRepository = {
  createDraft: (input) => db.orm.public.DescriptionImage.create(input),
  findById: (id) => db.orm.public.DescriptionImage.where({ id }).first(),
  findProject: (id) => db.orm.public.Project.select("id", "ownerId", "deletedAt").where({ id }).first(),
  findTask: (id) => db.orm.public.Task.select("id", "projectId", "deletedAt").where({ id }).first(),
  getProjectRole: async (projectId, userId) =>
    (await getProjectAccess(projectId, userId))?.role ?? null,
};

const safeErrorType = (error: unknown) =>
  error instanceof Error ? error.name : "UnknownError";

const authorizeUploadContext: NonNullable<DescriptionImageServiceDependencies["authorizeUpload"]> = async (
  context,
  uploaderId,
  repository,
) => {
  if (context.target === "PROJECT") {
    if (!context.projectId || context.taskId !== undefined) {
      throw new ApiError(400, "Invalid description image context");
    }
    const role = await repository.getProjectRole(context.projectId, uploaderId);
    if (role !== "OWNER") throw new ApiError(404, "Project not found");
    return { draftProjectId: context.projectId, draftTaskId: null };
  }

  if (!context.taskId || context.projectId !== undefined) {
    throw new ApiError(400, "Invalid description image context");
  }
  const task = await repository.findTask(context.taskId);
  if (!task || task.deletedAt !== null) throw new ApiError(404, "Task not found");
  if (!(await repository.getProjectRole(task.projectId, uploaderId))) {
    throw new ApiError(404, "Task not found");
  }
  return { draftProjectId: task.projectId, draftTaskId: task.id };
};

const canAccessImageContext = async (
  image: DescriptionImageRecord,
  requesterId: number,
  repository: DescriptionImageRepository,
) => {
  if (image.target === "PROJECT") {
    const isDraft = image.state === "DRAFT";
    const projectId = isDraft ? image.draftProjectId : image.projectId;
    if (projectId === null || image.taskId !== null) return false;
    if (isDraft && (image.projectId !== null || image.draftTaskId !== null)) return false;
    if (!isDraft && image.draftProjectId !== null) return false;
    return (await repository.getProjectRole(projectId, requesterId)) !== null;
  }

  if (image.target === "TASK") {
    const isDraft = image.state === "DRAFT";
    const taskId = isDraft ? image.draftTaskId : image.taskId;
    if (taskId === null || image.projectId !== null) return false;
    if (isDraft && (image.taskId !== null || image.draftProjectId === null)) return false;
    if (!isDraft && image.draftTaskId !== null) return false;
    const task = await repository.findTask(taskId);
    if (!task || task.deletedAt !== null) return false;
    if (image.state === "DRAFT" && image.draftProjectId !== task.projectId) return false;
    return (await repository.getProjectRole(task.projectId, requesterId)) !== null;
  }

  return false;
};

const cleanupStoredObject = async (
  storage: ImageStorage,
  storageKey: string,
  reason: "upload failure" | "metadata failure",
) => {
  try {
    await storage.delete(storageKey);
  } catch (error) {
    // The internal key is useful for reconciliation; provider URLs and error
    // messages are intentionally excluded from logs.
    console.error("Failed to clean up an unpersisted description image", {
      storageKey,
      reason,
      errorType: safeErrorType(error),
    });
  }
};

export const createDescriptionImageDraft = async (
  file: Express.Multer.File,
  context: { target: DescriptionImageTarget; projectId?: number; taskId?: number },
  uploaderId: number,
  dependencies: DescriptionImageServiceDependencies = {},
) => {
  const repository = dependencies.repository ?? databaseRepository;
  const { draftProjectId, draftTaskId } = await (dependencies.authorizeUpload ?? authorizeUploadContext)(
    context,
    uploaderId,
    repository,
  );

  let image: ValidatedDescriptionImage;
  try {
    image = await validateDescriptionImage(file);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error("Description image decoding failed", {
      errorType: safeErrorType(error),
    });
    throw new ApiError(400, "Image file is invalid or unsupported");
  }
  const storage = dependencies.storage ?? getTaskCommentImageStorage();
  const storageKey = `${randomUUID()}.${image.extension}`;

  try {
    await storage.store(storageKey, image.bytes);
  } catch (error) {
    await cleanupStoredObject(storage, storageKey, "upload failure");
    console.error("Description image storage upload failed", {
      errorType: safeErrorType(error),
    });
    throw new ApiError(502, "Image storage is currently unavailable");
  }

  try {
    return await repository.createDraft({
      target: context.target,
      state: "DRAFT",
      storageKey,
      projectId: null,
      taskId: null,
      draftProjectId,
      draftTaskId,
      uploadedById: uploaderId,
      originalFilename: image.originalFilename,
      mimeType: image.mimeType,
      sizeBytes: image.sizeBytes,
      draftExpiresAt: (dependencies.now?.() ?? Temporal.Now.instant())
        .add({ hours: DESCRIPTION_IMAGE_DRAFT_TTL_DAYS * 24 })
        .toString(),
      orphanedAt: null,
    });
  } catch (error) {
    console.error("Description image metadata persistence failed", {
      errorType: safeErrorType(error),
    });
    await cleanupStoredObject(storage, storageKey, "metadata failure");
    throw new ApiError(500, "Unable to save description image");
  }
};

export const getDescriptionImageDraft = async (
  imageId: number,
  requesterId: number,
  dependencies: DescriptionImageServiceDependencies = {},
) => {
  const storage = dependencies.storage ?? getTaskCommentImageStorage();
  const repository = dependencies.repository ?? databaseRepository;
  let image: DescriptionImageRecord | null;

  try {
    image = await repository.findById(imageId);
  } catch (error) {
    console.error("Description image metadata lookup failed", {
      errorType: safeErrorType(error),
    });
    throw new ApiError(500, "Unable to retrieve description image");
  }

  if (!image || !["DRAFT", "ATTACHED", "ORPHANED"].includes(image.state)) {
    throw new ApiError(404, "Description image not found");
  }

  if ((image.state === "DRAFT" || image.state === "ORPHANED") && image.uploadedById !== requesterId) {
    throw new ApiError(404, "Description image not found");
  }

  if (image.state === "DRAFT") {
    const now = dependencies.now?.() ?? Temporal.Now.instant();
    let expiresAt: Temporal.Instant;
    try {
      if (!image.draftExpiresAt) throw new Error("Missing draft expiry");
      expiresAt = Temporal.Instant.from(image.draftExpiresAt);
    } catch {
      throw new ApiError(404, "Description image not found");
    }
    if (Temporal.Instant.compare(expiresAt, now) <= 0) {
      throw new ApiError(404, "Description image not found");
    }
  }

  try {
    if (!(await canAccessImageContext(image, requesterId, repository))) {
      throw new ApiError(404, "Description image not found");
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error("Description image authorization lookup failed", {
      imageId,
      errorType: safeErrorType(error),
    });
    throw new ApiError(500, "Unable to retrieve description image");
  }

  let bytes: Buffer | null;
  try {
    bytes = await storage.retrieve(image.storageKey);
  } catch (error) {
    console.error("Description image storage retrieval failed", {
      imageId,
      errorType: safeErrorType(error),
    });
    throw new ApiError(502, "Image storage is currently unavailable");
  }

  if (!bytes) throw new ApiError(404, "Description image not found");

  let validated: ValidatedDescriptionImage;
  try {
    validated = await validateDescriptionImage({
      buffer: bytes,
      mimetype: image.mimeType,
      originalname: image.originalFilename,
    });
  } catch (error) {
    console.error("Stored description image failed integrity validation", {
      imageId,
      errorType: safeErrorType(error),
    });
    throw new ApiError(500, "Stored description image failed integrity validation");
  }

  if (validated.sizeBytes !== image.sizeBytes) {
    throw new ApiError(500, "Stored description image failed integrity validation");
  }

  return {
    bytes,
    mimeType: validated.mimeType,
    sizeBytes: validated.sizeBytes,
  };
};

