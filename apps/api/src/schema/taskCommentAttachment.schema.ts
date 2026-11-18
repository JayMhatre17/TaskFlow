import type { Express } from "express";
import { ApiError } from "../errors/api.error.js";

export const MAX_COMMENT_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_COMMENT_ATTACHMENTS = 5;

export type SupportedCommentImageMimeType =
  | "image/jpeg"
  | "image/png"
  | "image/webp";

export type ValidatedCommentImage = {
  bytes: Buffer;
  originalFilename: string;
  mimeType: SupportedCommentImageMimeType;
  sizeBytes: number;
  extension: "jpg" | "png" | "webp";
};

const signatures: Array<{
  mimeType: SupportedCommentImageMimeType;
  extension: ValidatedCommentImage["extension"];
  matches: (bytes: Buffer) => boolean;
}> = [
  {
    mimeType: "image/jpeg",
    extension: "jpg",
    matches: (bytes) =>
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff,
  },
  {
    mimeType: "image/png",
    extension: "png",
    matches: (bytes) =>
      bytes.length >= 8 &&
      bytes.subarray(0, 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
  },
  {
    mimeType: "image/webp",
    extension: "webp",
    matches: (bytes) =>
      bytes.length >= 12 &&
      bytes.toString("ascii", 0, 4) === "RIFF" &&
      bytes.toString("ascii", 8, 12) === "WEBP",
  },
];

export const sanitizeOriginalFilename = (filename: string): string => {
  const sanitized = Array.from(
    filename.normalize("NFC").replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim(),
  )
    .slice(0, 255)
    .join("");

  return sanitized || "image";
};

export const validateCommentImage = (
  file: Pick<Express.Multer.File, "buffer" | "mimetype" | "originalname" | "size">,
): ValidatedCommentImage => {
  const sizeBytes = file.buffer.byteLength;
  if (sizeBytes === 0) throw new ApiError(400, "Image file cannot be empty");
  if (sizeBytes > MAX_COMMENT_IMAGE_BYTES) {
    throw new ApiError(413, "Images cannot exceed 5 MB");
  }

  const signature = signatures.find(({ matches }) => matches(file.buffer));
  if (!signature || file.mimetype !== signature.mimeType) {
    throw new ApiError(400, "Only valid JPEG, PNG, or WebP images are supported");
  }

  return {
    bytes: file.buffer,
    originalFilename: sanitizeOriginalFilename(file.originalname),
    mimeType: signature.mimeType,
    sizeBytes,
    extension: signature.extension,
  };
};

