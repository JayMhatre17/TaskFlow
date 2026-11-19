import { randomUUID } from "node:crypto";
import { ApiError } from "../errors/api.error.js";
import { db } from "../prisma/db.js";
import {
  MAX_COMMENT_ATTACHMENTS,
  ValidatedCommentImage,
  validateCommentImage,
} from "../schema/taskCommentAttachment.schema.js";
import { ImageStorage } from "../storage/image-storage.js";
import { getTaskCommentImageStorage } from "../storage/image-storage-provider.js";
import { getProjectAccess } from "./projectAccess.service.js";

type AttachmentRecord = Awaited<
  ReturnType<typeof db.orm.public.TaskCommentAttachment.all>
>[number];

export type PublicTaskCommentAttachment = Pick<
  AttachmentRecord,
  "id" | "commentId" | "originalFilename" | "mimeType" | "sizeBytes" | "createdAt"
>;

const toPublicAttachment = (
  attachment: AttachmentRecord,
): PublicTaskCommentAttachment => ({
  id: attachment.id,
  commentId: attachment.commentId,
  originalFilename: attachment.originalFilename,
  mimeType: attachment.mimeType,
  sizeBytes: attachment.sizeBytes,
  createdAt: attachment.createdAt,
});

export const assertCommentAttachmentAccess = async (
  taskId: number,
  commentId: number,
  userId: number,
) => {
  const task = await db.orm.public.Task.where({
    id: taskId,
    deletedAt: null,
  }).first();
  if (!task) throw new ApiError(404, "Task not found");
  const access = await getProjectAccess(task.projectId, userId);
  if (!access) throw new ApiError(404, "Task not found");
  const comment = await db.orm.public.TaskComment.where({
    id: commentId,
    taskId,
    deletedAt: null,
  }).first();
  if (!comment) throw new ApiError(404, "Comment not found");
  return { comment, task, access };
};

export const storeValidatedCommentImages = async <T>(
  images: ValidatedCommentImage[],
  persist: (stored: Array<{
    storageKey: string;
    image: ValidatedCommentImage;
  }>) => Promise<T>,
  storage: ImageStorage = getTaskCommentImageStorage(),
): Promise<T> => {
  const stored: Array<{ storageKey: string; image: ValidatedCommentImage }> = [];
  const attemptedStorageKeys: string[] = [];

  try {
    for (const image of images) {
      const storageKey = `${randomUUID()}.${image.extension}`;
      attemptedStorageKeys.push(storageKey);
      await storage.store(storageKey, image.bytes);
      stored.push({ storageKey, image });
    }

    return await persist(stored);
  } catch (error) {
    const cleanup = await Promise.allSettled(
      attemptedStorageKeys.map((storageKey) => storage.delete(storageKey)),
    );
    cleanup.forEach((result) => {
      if (result.status === "rejected") {
        console.error("Failed to clean up an unpersisted comment image");
      }
    });
    throw error;
  }
};

export const createTaskCommentAttachments = async (
  taskId: number,
  commentId: number,
  userId: number,
  files: Express.Multer.File[],
  storage: ImageStorage = getTaskCommentImageStorage(),
) => {
  if (!files.length) throw new ApiError(400, "At least one image is required");
  if (files.length > MAX_COMMENT_ATTACHMENTS) {
    throw new ApiError(400, "A maximum of 5 images can be uploaded at once");
  }

  await assertCommentAttachmentAccess(taskId, commentId, userId);
  const images = files.map(validateCommentImage);
  const currentAttachments = await db.orm.public.TaskCommentAttachment.where({
    commentId,
  }).all();
  if (currentAttachments.length + images.length > MAX_COMMENT_ATTACHMENTS) {
    throw new ApiError(400, "A comment can have at most 5 images");
  }

  const created = await storeValidatedCommentImages(
    images,
    async (stored) =>
      db.transaction(async (tx) => {
        const currentComment = await tx.orm.public.TaskComment.where({
          id: commentId,
          taskId,
          deletedAt: null,
        }).first();
        if (!currentComment) throw new ApiError(404, "Comment not found");

        // A no-op compare-and-set update locks the comment row while the count
        // is checked and records are inserted, so concurrent uploads serialize.
        const locked = await tx.orm.public.TaskComment.where({
          id: commentId,
          taskId,
          deletedAt: null,
          updatedAt: currentComment.updatedAt,
        }).update({ updatedAt: currentComment.updatedAt });
        if (!locked) {
          throw new ApiError(409, "Comment changed while uploading; try again");
        }

        const attachments = await tx.orm.public.TaskCommentAttachment.where({
          commentId,
        }).all();
        if (attachments.length + stored.length > MAX_COMMENT_ATTACHMENTS) {
          throw new ApiError(400, "A comment can have at most 5 images");
        }

        const records: AttachmentRecord[] = [];
        for (const { storageKey, image } of stored) {
          records.push(
            await tx.orm.public.TaskCommentAttachment.create({
              commentId,
              storageKey,
              originalFilename: image.originalFilename,
              mimeType: image.mimeType,
              sizeBytes: image.sizeBytes,
            }),
          );
        }
        await tx.orm.public.TaskActivity.create({
          taskId,
          actorId: userId,
          action: "UPDATED",
          field: "attachments",
          description: `Attached ${records.length} image${records.length === 1 ? "" : "s"}`,
        });
        return records;
      }),
    storage,
  );

  return created.map(toPublicAttachment);
};

export const getTaskCommentAttachment = async (
  taskId: number,
  commentId: number,
  attachmentId: number,
  userId: number,
  storage: ImageStorage = getTaskCommentImageStorage(),
) => {
  await assertCommentAttachmentAccess(taskId, commentId, userId);
  const attachment = await db.orm.public.TaskCommentAttachment.where({
    id: attachmentId,
    commentId,
  }).first();
  if (!attachment) throw new ApiError(404, "Attachment not found");
  const bytes = await storage.retrieve(attachment.storageKey);
  if (!bytes) throw new ApiError(404, "Attachment not found");
  return { attachment: toPublicAttachment(attachment), bytes };
};

export const deleteTaskCommentAttachment = async (
  taskId: number,
  commentId: number,
  attachmentId: number,
  userId: number,
  storage: ImageStorage = getTaskCommentImageStorage(),
) => {
  const { comment, access } = await assertCommentAttachmentAccess(taskId, commentId, userId);
  if (comment.authorId !== userId && access.role !== "OWNER") {
    throw new ApiError(403, "You can only delete attachments from your own comments");
  }

  const attachment = await db.orm.public.TaskCommentAttachment.where({
    id: attachmentId,
    commentId,
  }).first();
  if (!attachment) throw new ApiError(404, "Attachment not found");

  const bytes = await storage.retrieve(attachment.storageKey);
  if (bytes) await storage.delete(attachment.storageKey);

  try {
    const removed = await db.transaction(async (tx) => {
      const current = await tx.orm.public.TaskCommentAttachment.where({
        id: attachmentId,
        commentId,
      }).first();
      if (!current) return false;
      await tx.orm.public.TaskCommentAttachment.where({
        id: attachmentId,
        commentId,
      }).deleteAll();
      await tx.orm.public.TaskActivity.create({
        taskId,
        actorId: userId,
        action: "UPDATED",
        field: "attachments",
        description: "Deleted an image attachment",
      });
      return true;
    });

    if (!removed && bytes) {
      const stillExists = await db.orm.public.TaskCommentAttachment.where({
        id: attachmentId,
        commentId,
      }).first();
      if (stillExists) await storage.store(attachment.storageKey, bytes);
    }
    return removed ? toPublicAttachment(attachment) : null;
  } catch (error) {
    if (bytes) {
      try {
        await storage.store(attachment.storageKey, bytes);
      } catch {
        console.error("Failed to restore a comment image after deletion failed");
      }
    }
    throw error;
  }
};

export const removeCommentAttachmentFiles = async (
  commentId: number,
  storage: ImageStorage = getTaskCommentImageStorage(),
) => {
  const attachments = await db.orm.public.TaskCommentAttachment.where({
    commentId,
  }).all();
  const snapshots: Array<{ storageKey: string; bytes: Buffer }> = [];

  try {
    for (const attachment of attachments) {
      const bytes = await storage.retrieve(attachment.storageKey);
      if (!bytes) continue;
      await storage.delete(attachment.storageKey);
      snapshots.push({ storageKey: attachment.storageKey, bytes });
    }
  } catch (error) {
    await restoreCommentAttachmentFiles(snapshots, storage);
    throw error;
  }

  return { attachments, snapshots };
};

export const restoreCommentAttachmentFiles = async (
  snapshots: Array<{ storageKey: string; bytes: Buffer }>,
  storage: ImageStorage = getTaskCommentImageStorage(),
) => {
  const results = await Promise.allSettled(
    snapshots.map(({ storageKey, bytes }) => storage.store(storageKey, bytes)),
  );
  results.forEach((result) => {
    if (result.status === "rejected") {
      console.error("Failed to restore a comment image after deletion failed");
    }
  });
};
