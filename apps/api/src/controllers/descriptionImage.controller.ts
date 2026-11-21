import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../errors/api.error.js";
import { createDescriptionImageDraft, getDescriptionImageDraft } from "../service/descriptionImage.service.js";
import { descriptionImageUploadTargetSchema } from "../schema/descriptionImage.schema.js";

const parsePositiveId = (value: string | string[]) => {
  if (typeof value !== "string") throw new ApiError(400, "Invalid image ID");
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new ApiError(400, "Invalid image ID");
  }
  return id;
};

export const createDescriptionImageController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    if (!req.file) throw new ApiError(400, "An image file is required");
    const targetInput = descriptionImageUploadTargetSchema.parse(
      req.params.projectId !== undefined ? "project" : "task",
    );
    const target: "PROJECT" | "TASK" = targetInput === "project" ? "PROJECT" : "TASK";
    const context = target === "PROJECT"
      ? { target, projectId: parsePositiveId(req.params.projectId) }
      : { target, taskId: parsePositiveId(req.params.taskId) };
    const image = await createDescriptionImageDraft(
      req.file,
      context,
      req.user!.id,
    );

    return res.status(201).json({
      image: {
        id: image.id,
        url: `/api/description-images/${image.id}`,
        mimeType: image.mimeType,
        sizeBytes: image.sizeBytes,
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getDescriptionImageController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const imageId = parsePositiveId(req.params.imageId);
    const image = await getDescriptionImageDraft(imageId, req.user!.id);

    res.set({
      "Content-Type": image.mimeType,
      "Content-Length": String(image.sizeBytes),
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    });
    return res.status(200).send(image.bytes);
  } catch (error) {
    return next(error);
  }
};
