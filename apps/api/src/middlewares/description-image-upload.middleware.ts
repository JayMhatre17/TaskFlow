import multer, { MulterError } from "multer";
import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../errors/api.error.js";
import { MAX_DESCRIPTION_IMAGE_BYTES } from "../schema/descriptionImage.schema.js";

const parseDescriptionImage = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_DESCRIPTION_IMAGE_BYTES,
    files: 1,
    fields: 0,
    // Busboy can emit partsLimit when the configured number is reached.
    // Allow the single file part and let `files` reject any second file.
    parts: 2,
  },
}).single("image");

export const uploadDescriptionImage = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  parseDescriptionImage(req, res, (error?: unknown) => {
    if (!error) return next();
    if (error instanceof MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return next(new ApiError(413, "Images cannot exceed 5 MiB"));
      }
      return next(new ApiError(400, "Invalid image upload"));
    }
    return next(error);
  });
};
