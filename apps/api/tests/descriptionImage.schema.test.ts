import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  MAX_DESCRIPTION_IMAGE_BYTES,
  MAX_DESCRIPTION_IMAGE_HEIGHT,
  MAX_DESCRIPTION_IMAGE_PIXELS,
  MAX_DESCRIPTION_IMAGE_WIDTH,
  descriptionImageUploadTargetSchema,
  sanitizeDescriptionImageFilename,
  validateDescriptionImage,
} from "../src/schema/descriptionImage.schema.js";

type ImageFormat = "jpeg" | "png" | "webp";

const makeImage = async (
  format: ImageFormat,
  width = 1,
  height = 1,
): Promise<Buffer> => {
  const image = sharp({
    create: { width, height, channels: 3, background: { r: 20, g: 40, b: 60 } },
  });
  if (format === "jpeg") return image.jpeg().toBuffer();
  if (format === "webp") return image.webp().toBuffer();
  return image.png().toBuffer();
};

const mimeType = (format: ImageFormat) =>
  format === "jpeg" ? "image/jpeg" : `image/${format}`;

const file = (bytes: Buffer, mimetype: string, originalname = "picture.img") => ({
  buffer: bytes,
  mimetype,
  originalname,
});

describe("description image upload validation", () => {
  it.each([
    ["JPEG", "jpeg", "jpg"],
    ["PNG", "png", "png"],
    ["WebP", "webp", "webp"],
  ] as const)("fully decodes a valid %s image", async (_name, format, extension) => {
    const bytes = await makeImage(format);
    const result = await validateDescriptionImage(file(bytes, mimeType(format)));
    expect(result).toMatchObject({
      mimeType: mimeType(format),
      extension,
      sizeBytes: bytes.byteLength,
      width: 1,
      height: 1,
    });
  });

  it.each([
    ["JPEG", "jpeg"],
    ["PNG", "png"],
    ["WebP", "webp"],
  ] as const)("rejects a truncated %s even when its header is intact", async (_name, format) => {
    const complete = await makeImage(format);
    const truncated = complete.subarray(0, complete.byteLength - 4);
    await expect(
      validateDescriptionImage(file(truncated, mimeType(format))),
    ).rejects.toThrow();
  });

  it("rejects corrupted, unsupported, and MIME-mismatched image data", async () => {
    const png = await makeImage("png");
    const corrupted = Buffer.from(png);
    corrupted[Math.floor(corrupted.byteLength / 2)] ^= 0xff;

    await expect(
      validateDescriptionImage(file(corrupted, "image/png")),
    ).rejects.toThrow();
    await expect(
      validateDescriptionImage(
        file(
          Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>'),
          "image/svg+xml",
        ),
      ),
    ).rejects.toThrow("Only valid JPEG, PNG, or WebP images are supported");
    await expect(
      validateDescriptionImage(file(png, "image/jpeg")),
    ).rejects.toThrow("Only valid JPEG, PNG, or WebP images are supported");
  });

  it("rejects empty and oversized files before decoding", async () => {
    await expect(
      validateDescriptionImage(file(Buffer.alloc(0), "image/png")),
    ).rejects.toThrow("Image file cannot be empty");
    await expect(
      validateDescriptionImage(
        file(Buffer.alloc(MAX_DESCRIPTION_IMAGE_BYTES + 1), "image/png"),
      ),
    ).rejects.toThrow("Images cannot exceed 5 MiB");
  });

  it.each([
    ["width", MAX_DESCRIPTION_IMAGE_WIDTH + 1, 1],
    ["height", 1, MAX_DESCRIPTION_IMAGE_HEIGHT + 1],
    ["total pixels", 4_001, 4_000],
  ] as const)("rejects excessive image %s", async (_name, width, height) => {
    expect(width * height > MAX_DESCRIPTION_IMAGE_PIXELS || width > MAX_DESCRIPTION_IMAGE_WIDTH || height > MAX_DESCRIPTION_IMAGE_HEIGHT).toBe(true);
    const bytes = await makeImage("png", width, height);
    await expect(
      validateDescriptionImage(file(bytes, "image/png")),
    ).rejects.toThrow("Image dimensions exceed the supported limits");
  });

  it("sanitizes filenames and accepts only project/task target intent", () => {
    expect(sanitizeDescriptionImageFilename("../path\\photo\n.png")).toBe(
      ".._path_photo_.png",
    );
    expect(sanitizeDescriptionImageFilename("  ")).toBe("image");
    expect(Array.from(sanitizeDescriptionImageFilename("x".repeat(300)))).toHaveLength(255);
    expect(descriptionImageUploadTargetSchema.safeParse("project").success).toBe(true);
    expect(descriptionImageUploadTargetSchema.safeParse("task").success).toBe(true);
    expect(descriptionImageUploadTargetSchema.safeParse("comment").success).toBe(false);
  });
});
