import multer, { MulterError } from "multer";
import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../errors/api.error.js";
import {
  MAX_COMMENT_ATTACHMENTS,
  MAX_COMMENT_IMAGE_BYTES,
} from "../schema/taskCommentAttachment.schema.js";

const parseImages = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_COMMENT_IMAGE_BYTES,
    files: MAX_COMMENT_ATTACHMENTS,
    fields: 0,
    // Busboy emits partsLimit when the configured count is reached, and
    // Multer treats that event as an error. Leave room for the fifth image;
    // the files limit and array maxCount still reject a sixth image.
    parts: MAX_COMMENT_ATTACHMENTS + 1,
  },
}).array("images", MAX_COMMENT_ATTACHMENTS);

export const uploadCommentImages = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  parseImages(req, res, (error?: unknown) => {
    if (!error) return next();
    if (error instanceof MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return next(new ApiError(413, "Images cannot exceed 5 MB"));
      }
      return next(new ApiError(400, "Invalid image upload"));
    }
    return next(error);
  });
};
