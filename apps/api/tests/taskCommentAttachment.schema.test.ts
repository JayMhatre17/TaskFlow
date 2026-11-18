import { describe, expect, it } from "vitest";
import {
  MAX_COMMENT_IMAGE_BYTES,
  sanitizeOriginalFilename,
  validateCommentImage,
} from "../src/schema/taskCommentAttachment.schema.js";

const file = (
  bytes: Buffer,
  mimetype = "image/png",
  originalname = "picture.png",
) => ({ buffer: bytes, mimetype, originalname, size: bytes.byteLength });

describe("task comment image validation", () => {
  it.each([
    ["JPEG", Buffer.from([0xff, 0xd8, 0xff, 0x00]), "image/jpeg", "jpg"],
    [
      "PNG",
      Buffer.from("89504e470d0a1a0a", "hex"),
      "image/png",
      "png",
    ],
    [
      "WebP",
      Buffer.from("524946460000000057454250", "hex"),
      "image/webp",
      "webp",
    ],
  ])("accepts a matching %s signature", (_name, bytes, mimetype, extension) => {
    expect(
      validateCommentImage(file(bytes as Buffer, mimetype as string)).extension,
    ).toBe(extension);
  });

  it("rejects unsupported SVG content", () => {
    expect(() =>
      validateCommentImage(file(Buffer.from("<svg></svg>"), "image/svg+xml")),
    ).toThrow("Only valid JPEG, PNG, or WebP images are supported");
  });

  it("rejects spoofed MIME types and invalid signatures", () => {
    expect(() =>
      validateCommentImage(file(Buffer.from("not a png"), "image/png")),
    ).toThrow("Only valid JPEG, PNG, or WebP images are supported");
    expect(() =>
      validateCommentImage(
        file(Buffer.from("89504e470d0a1a0a", "hex"), "image/jpeg"),
      ),
    ).toThrow("Only valid JPEG, PNG, or WebP images are supported");
  });

  it("rejects empty and oversized files", () => {
    expect(() => validateCommentImage(file(Buffer.alloc(0)))).toThrow(
      "Image file cannot be empty",
    );
    expect(() =>
      validateCommentImage(
        file(Buffer.alloc(MAX_COMMENT_IMAGE_BYTES + 1), "image/png"),
      ),
    ).toThrow("Images cannot exceed 5 MB");
  });

  it("sanitizes filenames for metadata without using them as storage keys", () => {
    expect(sanitizeOriginalFilename("../folder\\photo\n.png")).toBe(
      ".._folder_photo_.png",
    );
    expect(sanitizeOriginalFilename("  ")).toBe("image");
    expect(Array.from(sanitizeOriginalFilename("x".repeat(300)))).toHaveLength(
      255,
    );
  });
});
