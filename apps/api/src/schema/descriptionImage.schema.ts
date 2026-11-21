import type { Express } from "express";
import sharp from "sharp";
import { z } from "zod";
import { ApiError } from "../errors/api.error.js";

export const MAX_DESCRIPTION_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_DESCRIPTION_IMAGE_WIDTH = 8_000;
export const MAX_DESCRIPTION_IMAGE_HEIGHT = 8_000;
export const MAX_DESCRIPTION_IMAGE_PIXELS = 16_000_000;
export const DESCRIPTION_IMAGE_DRAFT_TTL_DAYS = 7;

export const descriptionImageUploadTargetSchema = z.enum(["project", "task"]);
export type DescriptionImageUploadTarget = z.infer<
  typeof descriptionImageUploadTargetSchema
>;
export type DescriptionImageTarget = "PROJECT" | "TASK";

export type SupportedDescriptionImageMimeType =
  | "image/jpeg"
  | "image/png"
  | "image/webp";

export type ValidatedDescriptionImage = {
  bytes: Buffer;
  originalFilename: string;
  mimeType: SupportedDescriptionImageMimeType;
  sizeBytes: number;
  extension: "jpg" | "png" | "webp";
  width: number;
  height: number;
};

export class DescriptionImageDecodeError extends Error {
  constructor() {
    super("Image content could not be decoded");
    this.name = "DescriptionImageDecodeError";
  }
}

const decodedFormats = {
  jpeg: { mimeType: "image/jpeg", extension: "jpg" },
  png: { mimeType: "image/png", extension: "png" },
  webp: { mimeType: "image/webp", extension: "webp" },
} as const;

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pngCrcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value >>> 1) ^ ((value & 1) === 1 ? 0xedb88320 : 0);
  }
  return value >>> 0;
});

const crc32 = (bytes: Buffer) => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (crc >>> 8) ^ pngCrcTable[(crc ^ byte) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const hasValidPngChunks = (bytes: Buffer) => {
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(pngSignature)) return false;

  let offset = 8;
  let sawHeader = false;
  let sawImageData = false;
  while (offset < bytes.length) {
    if (bytes.length - offset < 12) return false;
    const dataLength = bytes.readUInt32BE(offset);
    const chunkEnd = offset + 12 + dataLength;
    if (chunkEnd > bytes.length) return false;

    const chunkType = bytes.toString("ascii", offset + 4, offset + 8);
    const crcInput = bytes.subarray(offset + 4, offset + 8 + dataLength);
    if (crc32(crcInput) !== bytes.readUInt32BE(offset + 8 + dataLength)) return false;

    if (!sawHeader) {
      if (chunkType !== "IHDR" || dataLength !== 13) return false;
      sawHeader = true;
    } else if (chunkType === "IHDR") {
      return false;
    }

    if (chunkType === "IDAT") sawImageData = true;
    if (chunkType === "IEND") {
      return dataLength === 0 && sawImageData && chunkEnd === bytes.length;
    }
    offset = chunkEnd;
  }
  return false;
};

const hasValidJpegEnd = (bytes: Buffer) =>
  bytes.length >= 4 &&
  bytes[0] === 0xff && bytes[1] === 0xd8 &&
  bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;

const hasValidWebpChunks = (bytes: Buffer) => {
  if (
    bytes.length < 20 ||
    bytes.toString("ascii", 0, 4) !== "RIFF" ||
    bytes.toString("ascii", 8, 12) !== "WEBP" ||
    bytes.readUInt32LE(4) !== bytes.length - 8
  ) {
    return false;
  }

  let offset = 12;
  let sawImageChunk = false;
  while (offset < bytes.length) {
    if (bytes.length - offset < 8) return false;
    const chunkType = bytes.toString("ascii", offset, offset + 4);
    const chunkLength = bytes.readUInt32LE(offset + 4);
    const chunkEnd = offset + 8 + chunkLength + (chunkLength % 2);
    if (chunkEnd > bytes.length) return false;
    if (["VP8 ", "VP8L", "ANMF"].includes(chunkType)) sawImageChunk = true;
    offset = chunkEnd;
  }
  return offset === bytes.length && sawImageChunk;
};

const hasValidContainer = (
  format: keyof typeof decodedFormats,
  bytes: Buffer,
) => {
  if (format === "png") return hasValidPngChunks(bytes);
  if (format === "jpeg") return hasValidJpegEnd(bytes);
  return hasValidWebpChunks(bytes);
};

export const sanitizeDescriptionImageFilename = (filename: string): string => {
  const sanitized = Array.from(
    filename.normalize("NFC").replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim(),
  )
    .slice(0, 255)
    .join("");

  return sanitized || "image";
};

export const validateDescriptionImage = async (
  file: Pick<
    Express.Multer.File,
    "buffer" | "mimetype" | "originalname"
  >,
): Promise<ValidatedDescriptionImage> => {
  if (!Buffer.isBuffer(file.buffer) || file.buffer.byteLength === 0) {
    throw new ApiError(400, "Image file cannot be empty");
  }

  const sizeBytes = file.buffer.byteLength;
  if (sizeBytes > MAX_DESCRIPTION_IMAGE_BYTES) {
    throw new ApiError(413, "Images cannot exceed 5 MiB");
  }

  const metadata = await sharp(file.buffer, { failOn: "warning" })
    .metadata()
    .catch(() => {
      throw new DescriptionImageDecodeError();
    });
  const decoded = metadata.format
    ? decodedFormats[metadata.format as keyof typeof decodedFormats]
    : undefined;

  if (!decoded || file.mimetype !== decoded.mimeType) {
    throw new ApiError(400, "Only valid JPEG, PNG, or WebP images are supported");
  }
  if (!hasValidContainer(metadata.format as keyof typeof decodedFormats, file.buffer)) {
    throw new ApiError(400, "Image file is malformed or truncated");
  }

  const { width, height } = metadata;
  if (
    !width ||
    !height ||
    width > MAX_DESCRIPTION_IMAGE_WIDTH ||
    height > MAX_DESCRIPTION_IMAGE_HEIGHT ||
    width * height > MAX_DESCRIPTION_IMAGE_PIXELS
  ) {
    throw new ApiError(400, "Image dimensions exceed the supported limits");
  }

  // Metadata parsing reads headers only. Decode the pixels as well so a
  // truncated or corrupt image cannot pass based on a valid-looking header.
  if (metadata.pages && metadata.pages > 1) {
    throw new ApiError(400, "Animated or multi-page images are not supported");
  }
  await sharp(file.buffer, {
      failOn: "warning",
      limitInputPixels: MAX_DESCRIPTION_IMAGE_PIXELS,
    })
    .stats()
    .catch(() => {
      throw new DescriptionImageDecodeError();
    });

  return {
    bytes: file.buffer,
    originalFilename: sanitizeDescriptionImageFilename(file.originalname),
    mimeType: decoded.mimeType,
    sizeBytes,
    extension: decoded.extension,
    width,
    height,
  };
};
