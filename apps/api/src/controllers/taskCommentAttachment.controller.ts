import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../errors/api.error.js";
import { validateCommentImage } from "../schema/taskCommentAttachment.schema.js";
import {
  assertCommentAttachmentAccess,
  createTaskCommentAttachments,
  deleteTaskCommentAttachment,
  getTaskCommentAttachment,
} from "../service/taskCommentAttachment.service.js";
import { parsePositiveId } from "./taskComment.controller.js";

const parseAttachmentRouteIds = (req: Request) => ({
  taskId: parsePositiveId(req.params.taskId, "task ID"),
  commentId: parsePositiveId(req.params.commentId, "comment ID"),
  attachmentId: req.params.attachmentId
    ? parsePositiveId(req.params.attachmentId, "attachment ID")
    : undefined,
});

// Run authorization before Multer buffers up to 25 MB of upload content.
export const authorizeCommentAttachmentAccess = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  try {
    const { taskId, commentId } = parseAttachmentRouteIds(req);
    await assertCommentAttachmentAccess(taskId, commentId, req.user!.id);
    return next();
  } catch (error) {
    return next(error);
  }
};

export const createTaskCommentAttachmentsController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { taskId, commentId } = parseAttachmentRouteIds(req);
    const files = Array.isArray(req.files)
      ? (req.files as Express.Multer.File[])
      : [];
    const attachments = await createTaskCommentAttachments(
      taskId,
      commentId,
      req.user!.id,
      files,
    );
    return res.status(201).json({ attachments });
  } catch (error) {
    return next(error);
  }
};

export const getTaskCommentAttachmentController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { taskId, commentId, attachmentId } = parseAttachmentRouteIds(req);
    if (!attachmentId) throw new ApiError(400, "Invalid attachment ID");
    const { attachment, bytes } = await getTaskCommentAttachment(
      taskId,
      commentId,
      attachmentId,
      req.user!.id,
    );

    let verified: ReturnType<typeof validateCommentImage>;
    try {
      verified = validateCommentImage({
        buffer: bytes,
        size: bytes.byteLength,
        mimetype: attachment.mimeType,
        originalname: attachment.originalFilename,
      });
    } catch {
      throw new ApiError(500, "Stored attachment failed integrity validation");
    }
    if (verified.sizeBytes !== attachment.sizeBytes) {
      throw new ApiError(500, "Stored attachment failed integrity validation");
    }

    res.set({
      "Content-Type": attachment.mimeType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    });
    return res.status(200).send(bytes);
  } catch (error) {
    return next(error);
  }
};

export const deleteTaskCommentAttachmentController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { taskId, commentId, attachmentId } = parseAttachmentRouteIds(req);
    if (!attachmentId) throw new ApiError(400, "Invalid attachment ID");
    const deleted = await deleteTaskCommentAttachment(
      taskId,
      commentId,
      attachmentId,
      req.user!.id,
    );
    if (!deleted) throw new ApiError(404, "Attachment not found");
    return res.status(204).send();
  } catch (error) {
    return next(error);
  }
};
