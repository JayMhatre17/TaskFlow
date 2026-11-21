import { Temporal } from "@js-temporal/polyfill";
import { ApiError } from "../errors/api.error.js";
import { db } from "../prisma/db.js";
import type { RichTextDocument } from "../schema/rich-text.schema.js";
import type { DescriptionImageRecord } from "./descriptionImage.service.js";

export const MAX_DESCRIPTION_IMAGES_PER_DESCRIPTION = 10;

export type DescriptionImageAssociationTarget =
  | { kind: "PROJECT"; projectId: number }
  | { kind: "TASK"; projectId: number; taskId: number };

type TransactionClient = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type DescriptionImageAssociationRepository = {
  findById: (id: number) => Promise<DescriptionImageRecord | null>;
  listAttachedToProject: (projectId: number) => Promise<DescriptionImageRecord[]>;
  listAttachedToTask: (taskId: number) => Promise<DescriptionImageRecord[]>;
  listTaskImages: (taskId: number) => Promise<DescriptionImageRecord[]>;
  update: (
    id: number,
    values: Partial<DescriptionImageRecord>,
  ) => Promise<DescriptionImageRecord | null>;
};

const repositoryFor = (
  client: TransactionClient,
): DescriptionImageAssociationRepository => ({
  findById: (id) => client.orm.public.DescriptionImage.where({ id }).first(),
  listAttachedToProject: async (projectId) =>
    await client.orm.public.DescriptionImage.where({ projectId, state: "ATTACHED" }).all(),
  listAttachedToTask: async (taskId) =>
    await client.orm.public.DescriptionImage.where({ taskId, state: "ATTACHED" }).all(),
  listTaskImages: async (taskId) => {
    const [attached, drafts] = await Promise.all([
      client.orm.public.DescriptionImage.where({ taskId }).all(),
      client.orm.public.DescriptionImage.where({ draftTaskId: taskId }).all(),
    ]);
    const byId = new Map([...attached, ...drafts].map((image) => [image.id, image]));
    return [...byId.values()];
  },
  update: (id, values) => client.orm.public.DescriptionImage.where({ id }).update(values),
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Extract only the exact same-origin URL emitted by the DescriptionImage API. */
export const extractDescriptionImageIds = (content: unknown): number[] => {
  const ids = new Set<number>();
  const visit = (node: unknown) => {
    if (!isObject(node)) return;

    if (node.type === "image" && isObject(node.attrs) && typeof node.attrs.src === "string") {
      const match = /^\/api\/description-images\/([1-9]\d*)$/.exec(node.attrs.src);
      if (match) {
        const id = Number(match[1]);
        if (Number.isSafeInteger(id) && id > 0) ids.add(id);
      }
    }

    if (Array.isArray(node.content)) node.content.forEach(visit);
  };

  if (isObject(content) && content.type === "doc" && Array.isArray(content.content)) {
    content.content.forEach(visit);
  }

  const result = [...ids];
  if (result.length > MAX_DESCRIPTION_IMAGES_PER_DESCRIPTION) {
    throw new ApiError(400, `A description can contain at most ${MAX_DESCRIPTION_IMAGES_PER_DESCRIPTION} uploaded images`);
  }
  return result;
};

const belongsToTarget = (
  image: DescriptionImageRecord,
  target: DescriptionImageAssociationTarget,
) => {
  if (target.kind === "PROJECT") {
    return image.target === "PROJECT" && image.projectId === target.projectId && image.taskId === null;
  }
  return image.target === "TASK" && image.taskId === target.taskId && image.projectId === null;
};

const hasMatchingDraftContext = (
  image: DescriptionImageRecord,
  target: DescriptionImageAssociationTarget,
) => target.kind === "PROJECT"
  ? image.projectId === null && image.taskId === null &&
    image.draftProjectId === target.projectId && image.draftTaskId === null &&
    image.orphanedAt === null
  : image.projectId === null && image.taskId === null &&
    image.draftProjectId === target.projectId && image.draftTaskId === target.taskId &&
    image.orphanedAt === null;

export const associateDescriptionImages = async (
  client: TransactionClient,
  target: DescriptionImageAssociationTarget,
  editorId: number,
  previousContent: unknown,
  nextContent: unknown,
  now: Temporal.Instant = Temporal.Now.instant(),
  repository: DescriptionImageAssociationRepository = repositoryFor(client),
) => {
  const nextIds = extractDescriptionImageIds(nextContent);
  // Previous content is extracted as well so malformed legacy content cannot
  // introduce an arbitrary reference; the target's attached-row scan is the
  // source of truth for lifecycle transitions.
  const previousIds = extractDescriptionImageIds(previousContent);
  const nextIdSet = new Set(nextIds);
  if (nextIds.length === 0 && previousIds.length === 0) return;
  const nowString = now.toString();

  // Validate every reference before changing any lifecycle state. The caller's
  // transaction also contains the description write, so any later failure rolls
  // the complete association update back.
  const records = new Map<number, DescriptionImageRecord>();
  for (const id of nextIds) {
    const image = await repository.findById(id);
    if (!image || image.target !== target.kind) {
      throw new ApiError(400, "One or more description images cannot be attached");
    }

    if (image.state === "DRAFT") {
      let expiresAt: Temporal.Instant;
      try {
        if (image.uploadedById !== editorId || !image.draftExpiresAt || !hasMatchingDraftContext(image, target)) throw new Error();
        expiresAt = Temporal.Instant.from(image.draftExpiresAt);
      } catch {
        throw new ApiError(400, "One or more description images cannot be attached");
      }
      if (Temporal.Instant.compare(expiresAt, now) <= 0) {
        throw new ApiError(400, "One or more description images cannot be attached");
      }
    } else if (image.state === "ATTACHED" || image.state === "ORPHANED") {
      if (!belongsToTarget(image, target)) {
        throw new ApiError(400, "One or more description images cannot be attached");
      }
      if (image.draftProjectId !== null || image.draftTaskId !== null || image.draftExpiresAt !== null) {
        throw new ApiError(400, "One or more description images cannot be attached");
      }
      if (image.state === "ATTACHED" && image.orphanedAt !== null) {
        throw new ApiError(400, "One or more description images cannot be attached");
      }
      if (image.state === "ORPHANED" && (!image.orphanedAt || image.uploadedById !== editorId)) {
        throw new ApiError(400, "One or more description images cannot be attached");
      }
    } else {
      throw new ApiError(400, "One or more description images cannot be attached");
    }

    records.set(id, image);
  }

  const attached = target.kind === "PROJECT"
    ? await repository.listAttachedToProject(target.projectId)
    : await repository.listAttachedToTask(target.taskId);

  for (const image of records.values()) {
    if (image.state === "ATTACHED") continue;
    const updated = await repository.update(image.id, {
      state: "ATTACHED",
      projectId: target.kind === "PROJECT" ? target.projectId : null,
      taskId: target.kind === "TASK" ? target.taskId : null,
      draftProjectId: null,
      draftTaskId: null,
      draftExpiresAt: null,
      orphanedAt: null,
    });
    if (!updated) throw new ApiError(409, "Description changed concurrently; retry the update");
  }

  for (const image of attached) {
    if (nextIdSet.has(image.id)) continue;
    const updated = await repository.update(image.id, {
      state: "ORPHANED",
      orphanedAt: nowString,
      draftProjectId: null,
      draftTaskId: null,
      draftExpiresAt: null,
    });
    if (!updated) throw new ApiError(409, "Description changed concurrently; retry the update");
  }

};

export const assertTaskHasNoDescriptionImagesBeforeMove = async (
  client: TransactionClient,
  taskId: number,
  repository: DescriptionImageAssociationRepository = repositoryFor(client),
) => {
  const images = await repository.listTaskImages(taskId);
  if (images.some((image) => image.state !== "DELETING")) {
    throw new ApiError(409, "A task with description images cannot be moved to another project");
  }
};

export const getDescriptionImageReferenceIds = (
  document: RichTextDocument | null | undefined,
) => extractDescriptionImageIds(document);
