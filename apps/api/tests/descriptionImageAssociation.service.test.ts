import { Temporal } from "@js-temporal/polyfill";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/errors/api.error.js";
import {
  associateDescriptionImages,
  assertTaskHasNoDescriptionImagesBeforeMove,
  extractDescriptionImageIds,
  type DescriptionImageAssociationRepository,
} from "../src/service/descriptionImageAssociation.service.js";
import type { DescriptionImageRecord } from "../src/service/descriptionImage.service.js";

const now = Temporal.Instant.from("2026-11-20T00:00:00Z");
const imageNode = (id: number) => ({ type: "image", attrs: { src: `/api/description-images/${id}` } });
const doc = (...content: unknown[]) => ({ version: 1, type: "doc", content });

const makeImage = (
  id: number,
  values: Partial<DescriptionImageRecord> = {},
): DescriptionImageRecord => ({
  id,
  target: "PROJECT",
  state: "DRAFT",
  storageKey: `private-${id}.png`,
  projectId: null,
  taskId: null,
  draftProjectId: 23,
  draftTaskId: null,
  uploadedById: 7,
  originalFilename: "image.png",
  mimeType: "image/png",
  sizeBytes: 68,
  createdAt: "2026-11-20T00:00:00Z",
  draftExpiresAt: "2026-11-27T00:00:00Z",
  orphanedAt: null,
  ...values,
}) as DescriptionImageRecord;

const makeRepository = (initial: DescriptionImageRecord[] = []) => {
  const rows = new Map(initial.map((image) => [image.id, image]));
  const repository: DescriptionImageAssociationRepository = {
    findById: vi.fn(async (id) => rows.get(id) ?? null),
    listAttachedToProject: vi.fn(async (projectId) => [...rows.values()].filter((image) => image.projectId === projectId && image.state === "ATTACHED")),
    listAttachedToTask: vi.fn(async (taskId) => [...rows.values()].filter((image) => image.taskId === taskId && image.state === "ATTACHED")),
    listTaskImages: vi.fn(async (taskId) => [...rows.values()].filter((image) => image.taskId === taskId || image.draftTaskId === taskId)),
    update: vi.fn(async (id, values) => {
      const current = rows.get(id);
      if (!current) return null;
      const updated = { ...current, ...values } as DescriptionImageRecord;
      rows.set(id, updated);
      return updated;
    }),
  };
  return { repository, rows };
};

const projectTarget = { kind: "PROJECT" as const, projectId: 23 };

describe("DescriptionImage association service", () => {
  it("extracts and deduplicates only exact internal image-node references recursively", () => {
    expect(extractDescriptionImageIds(doc(
      imageNode(8),
      { type: "blockquote", content: [imageNode(8), imageNode(9)] },
      { type: "image", attrs: { src: "https://cdn.example.com/a.png" } },
      { type: "paragraph", attrs: { src: "/api/description-images/10" }, content: [{ type: "text", text: "/api/description-images/11" }] },
      { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [imageNode(12)] }] }] },
      imageNode(0),
      imageNode(13),
    ))).toEqual([8, 9, 12, 13]);
  });

  it("counts duplicate references once and attaches matching uploader-owned project drafts", async () => {
    const draft = makeImage(8);
    const { repository, rows } = makeRepository([draft]);
    await associateDescriptionImages({} as never, projectTarget, 7, null, doc(imageNode(8), imageNode(8)), now, repository);
    expect(rows.get(8)).toMatchObject({
      state: "ATTACHED", projectId: 23, taskId: null,
      draftProjectId: null, draftTaskId: null, draftExpiresAt: null, orphanedAt: null,
    });
    expect(repository.findById).toHaveBeenCalledOnce();
  });

  it("rejects more than ten unique internal references", () => {
    const content = doc(...Array.from({ length: 11 }, (_, index) => imageNode(index + 1)));
    expect(() => extractDescriptionImageIds(content)).toThrow(ApiError);
  });

  it.each([
    ["wrong uploader", makeImage(8, { uploadedById: 99 })],
    ["wrong target", makeImage(8)],
    ["cross-project", makeImage(8, { draftProjectId: 24 })],
    ["expired draft", makeImage(8, { draftExpiresAt: "2026-11-20T00:00:00Z" })],
    ["cross-task", makeImage(8, { target: "TASK" as const, draftTaskId: 78 })],
  ])("rejects %s references before changing image state", async (_name, image) => {
    const { repository, rows } = makeRepository([image]);
    await expect(associateDescriptionImages(
      {} as never,
      { kind: "TASK", projectId: 23, taskId: 77 },
      7,
      null,
      doc(imageNode(8)),
      now,
      repository,
    )).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.update).not.toHaveBeenCalled();
    expect(rows.get(8)?.state).toBe("DRAFT");
  });

  it("rejects an image belonging to a different Project", async () => {
    const attached = makeImage(8, {
      state: "ATTACHED", target: "PROJECT", projectId: 24,
      draftProjectId: null, draftExpiresAt: null,
    });
    const { repository } = makeRepository([attached]);
    await expect(associateDescriptionImages(
      {} as never, projectTarget, 7, null, doc(imageNode(8)), now, repository,
    )).rejects.toMatchObject({ statusCode: 400 });
  });

  it("moves removed attached images to ORPHANED and restores same-context orphaned images", async () => {
    const removed = makeImage(8, {
      state: "ATTACHED", projectId: 23, draftProjectId: null,
      draftExpiresAt: null, orphanedAt: null,
    });
    const retained = makeImage(9, {
      state: "ORPHANED", projectId: 23, draftProjectId: null,
      draftExpiresAt: null, orphanedAt: "2026-11-19T00:00:00Z",
    });
    const { repository, rows } = makeRepository([removed, retained]);
    await associateDescriptionImages(
      {} as never, projectTarget, 7, doc(imageNode(8)), doc(imageNode(9)), now, repository,
    );
    expect(rows.get(8)).toMatchObject({ state: "ORPHANED", orphanedAt: now.toString() });
    expect(rows.get(9)).toMatchObject({ state: "ATTACHED", projectId: 23, orphanedAt: null, draftExpiresAt: null });
  });

  it("attaches a task draft only to the exact Task and its derived Project context", async () => {
    const draft = makeImage(8, {
      target: "TASK", draftProjectId: 23, draftTaskId: 77,
    });
    const { repository, rows } = makeRepository([draft]);
    await associateDescriptionImages(
      {} as never,
      { kind: "TASK", projectId: 23, taskId: 77 },
      7,
      null,
      doc(imageNode(8)),
      now,
      repository,
    );
    expect(rows.get(8)).toMatchObject({ state: "ATTACHED", projectId: null, taskId: 77, draftProjectId: null, draftTaskId: null });
  });

  it("rejects task project moves while any task image context remains", async () => {
    const draft = makeImage(8, { target: "TASK", draftTaskId: 77, draftProjectId: 23 });
    const { repository } = makeRepository([draft]);
    await expect(assertTaskHasNoDescriptionImagesBeforeMove({} as never, 77, repository))
      .rejects.toMatchObject({ statusCode: 409 });
  });

  it("validates all references before making any transition, allowing the caller transaction to roll back cleanly", async () => {
    const valid = makeImage(8);
    const invalid = makeImage(9, { uploadedById: 99 });
    const { repository, rows } = makeRepository([valid, invalid]);
    await expect(associateDescriptionImages(
      {} as never, projectTarget, 7, null, doc(imageNode(8), imageNode(9)), now, repository,
    )).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.update).not.toHaveBeenCalled();
    expect(rows.get(8)?.state).toBe("DRAFT");
  });
});
