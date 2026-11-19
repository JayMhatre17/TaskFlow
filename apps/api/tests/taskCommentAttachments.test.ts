import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Temporal } from "@js-temporal/polyfill";
import app from "../src/app.js";
import { db } from "../src/prisma/db.js";
import { createSession } from "../src/service/session.service.js";
import { hashpassword } from "../src/utils/password.js";
import { getTaskCommentImageStorage } from "../src/storage/image-storage-provider.js";

const onePixelPng = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c636000020000050001a5f645400000000049454e44ae426082",
  "hex",
);

type AuthenticatedAgent = Pick<
  ReturnType<typeof request.agent>,
  "get" | "post" | "delete"
>;

describe("Task comment image attachments API", () => {
  const userIds: number[] = [];
  const sessionIds: string[] = [];
  const commentIds: number[] = [];
  let projectId: number;
  let taskId: number;
  let ownerId: number;
  let memberId: number;
  let ownerAgent: AuthenticatedAgent;
  let memberAgent: AuthenticatedAgent;
  let outsiderAgent: AuthenticatedAgent;
  let currentCommentId: number | undefined;
  let storageDirectory: string;
  let originalStorageDirectory: string | undefined;

  const createUserAgent = async (label: string, passwordHash: string) => {
    const user = await db.orm.public.User.create({
      name: `Image Attachment ${label}`,
      email: `image-attachment-${label}-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2)}@example.com`,
      passwordHash,
    });
    userIds.push(user.id);
    const session = await createSession(user.id);
    sessionIds.push(session.id);
    const cookie = `taskflow_session=${session.id}`;
    const agent: AuthenticatedAgent = {
      get: (url) => request(app).get(url).set("Cookie", cookie),
      post: (url) => request(app).post(url).set("Cookie", cookie),
      delete: (url) => request(app).delete(url).set("Cookie", cookie),
    };
    return { user, agent };
  };

  beforeAll(async () => {
    originalStorageDirectory = process.env.TASKFLOW_STORAGE_DIR;
    storageDirectory = await mkdtemp(
      path.join(os.tmpdir(), "taskflow-comment-attachment-api-"),
    );
    process.env.TASKFLOW_STORAGE_DIR = storageDirectory;

    const passwordHash = await hashpassword("test-password");
    const owner = await createUserAgent("owner", passwordHash);
    const member = await createUserAgent("member", passwordHash);
    const outsider = await createUserAgent("outsider", passwordHash);
    ownerAgent = owner.agent;
    memberAgent = member.agent;
    outsiderAgent = outsider.agent;
    ownerId = owner.user.id;
    memberId = member.user.id;

    const project = await db.orm.public.Project.create({
      name: `[TEST] Attachment Project ${Date.now()}`,
      description: "Attachment API test",
      status: "Active",
      startDate: Temporal.Instant.from("2026-01-01T00:00:00Z"),
      dueDate: Temporal.Instant.from("2026-12-31T00:00:00Z"),
      ownerId: owner.user.id,
    });
    projectId = project.id;
    await db.orm.public.ProjectMember.create({
      projectId,
      userId: member.user.id,
      addedById: owner.user.id,
      joinedAt: new Date().toISOString(),
      removedAt: null,
    });
    const task = await db.orm.public.Task.create({
      title: `[TEST] Attachment Task ${Date.now()}`,
      description: "Attachment API test",
      status: 1,
      priority: 2,
      projectId,
      creatorId: owner.user.id,
    });
    taskId = task.id;
  });

  beforeEach(async () => {
    const response = await ownerAgent
      .post(`/api/tasks/${taskId}/comments`)
      .send({ content: "Attachment fixture comment" });
    expect(response.status).toBe(201);
    currentCommentId = response.body.comment.id as number;
    commentIds.push(currentCommentId);
  });

  afterEach(async () => {
    if (!currentCommentId) return;
    const attachments = await db.orm.public.TaskCommentAttachment.where({
      commentId: currentCommentId,
    }).all();
    const storage = getTaskCommentImageStorage();
    await Promise.all(
      attachments.map((attachment) => storage.delete(attachment.storageKey)),
    );
    await db.orm.public.TaskCommentAttachment.where({
      commentId: currentCommentId,
    }).deleteAll();
    await db.orm.public.TaskComment.where({ id: currentCommentId }).deleteAll();
    currentCommentId = undefined;
  });

  afterAll(async () => {
    try {
      for (const commentId of commentIds) {
        const attachments = await db.orm.public.TaskCommentAttachment.where({
          commentId,
        }).all();
        const storage = getTaskCommentImageStorage();
        await Promise.all(
          attachments.map((attachment) => storage.delete(attachment.storageKey)),
        );
        await db.orm.public.TaskCommentAttachment.where({ commentId }).deleteAll();
        await db.orm.public.TaskComment.where({ id: commentId }).deleteAll();
      }
      if (taskId) await db.orm.public.Task.where({ id: taskId }).deleteAll();
      if (projectId) {
        await db.orm.public.ProjectMember.where({ projectId }).deleteAll();
        await db.orm.public.Project.where({ id: projectId }).deleteAll();
      }
      for (const sessionId of sessionIds) {
        await db.orm.public.Session.where({ id: sessionId }).deleteAll();
      }
      for (const userId of userIds) {
        await db.orm.public.User.where({ id: userId }).deleteAll();
      }
    } finally {
      if (storageDirectory) {
        await rm(storageDirectory, { recursive: true, force: true });
      }
      if (originalStorageDirectory === undefined) {
        delete process.env.TASKFLOW_STORAGE_DIR;
      } else {
        process.env.TASKFLOW_STORAGE_DIR = originalStorageDirectory;
      }
    }
  });

  const upload = (agent: AuthenticatedAgent, commentId: number) =>
    agent
      .post(`/api/tasks/${taskId}/comments/${commentId}/attachments`)
      .attach("images", onePixelPng, {
        filename: "one-pixel.png",
        contentType: "image/png",
      });

  it("uploads, lists, and retrieves a valid image for an active project member", async () => {
    const priorAttachmentActivities = await db.orm.public.TaskActivity.where({
      taskId,
      field: "attachments",
    }).all();
    const created = await upload(memberAgent, currentCommentId!);
    expect(created.status).toBe(201);
    expect(created.body.attachments).toHaveLength(1);
    const publicAttachment = created.body.attachments[0];
    expect(publicAttachment).toMatchObject({
      commentId: currentCommentId,
      originalFilename: "one-pixel.png",
      mimeType: "image/png",
      sizeBytes: onePixelPng.byteLength,
    });
    expect(publicAttachment).not.toHaveProperty("storageKey");

    const listed = await ownerAgent.get(`/api/tasks/${taskId}/comments`);
    expect(listed.status).toBe(200);
    expect(listed.body.comments[0].attachments).toEqual([publicAttachment]);

    const retrieved = await memberAgent.get(
      `/api/tasks/${taskId}/comments/${currentCommentId}/attachments/${publicAttachment.id}`,
    );
    expect(retrieved.status).toBe(200);
    expect(retrieved.headers["content-type"]).toContain("image/png");
    expect(retrieved.headers["x-content-type-options"]).toBe("nosniff");
    expect(retrieved.body).toEqual(onePixelPng);
    const attachmentActivities = await db.orm.public.TaskActivity.where({
      taskId,
      field: "attachments",
    }).all();
    expect(attachmentActivities).toHaveLength(priorAttachmentActivities.length + 1);
    const uploadActivity = await db.orm.public.TaskActivity.where({
      taskId,
      field: "attachments",
    }).orderBy((activity) => activity.id.desc()).first();
    expect(uploadActivity).toMatchObject({
      actorId: memberId,
      action: "UPDATED",
      description: "Attached 1 image",
    });
  });

  it("rejects unsupported formats and invalid image signatures", async () => {
    const unsupported = await ownerAgent
      .post(`/api/tasks/${taskId}/comments/${currentCommentId}/attachments`)
      .attach("images", Buffer.from("<svg></svg>"), {
        filename: "vector.svg",
        contentType: "image/svg+xml",
      });
    expect(unsupported.status).toBe(400);

    const invalid = await ownerAgent
      .post(`/api/tasks/${taskId}/comments/${currentCommentId}/attachments`)
      .attach("images", Buffer.from("not an image"), {
        filename: "fake.png",
        contentType: "image/png",
      });
    expect(invalid.status).toBe(400);

    expect(
      await db.orm.public.TaskCommentAttachment.where({
        commentId: currentCommentId!,
      }).all(),
    ).toHaveLength(0);
  });

  it("rejects images larger than 5 MB", async () => {
    const response = await ownerAgent
      .post(`/api/tasks/${taskId}/comments/${currentCommentId}/attachments`)
      .attach("images", Buffer.alloc(5 * 1024 * 1024 + 1, 0), {
        filename: "large.png",
        contentType: "image/png",
      });
    expect(response.status).toBe(413);
  });

  it("limits each comment to five attachments", async () => {
    const first = await ownerAgent
      .post(`/api/tasks/${taskId}/comments/${currentCommentId}/attachments`)
      .attach("images", onePixelPng, { filename: "1.png", contentType: "image/png" })
      .attach("images", onePixelPng, { filename: "2.png", contentType: "image/png" })
      .attach("images", onePixelPng, { filename: "3.png", contentType: "image/png" })
      .attach("images", onePixelPng, { filename: "4.png", contentType: "image/png" })
      .attach("images", onePixelPng, { filename: "5.png", contentType: "image/png" });
    expect(first.status).toBe(201);

    const sixth = await upload(ownerAgent, currentCommentId!);
    expect(sixth.status).toBe(400);
    expect(
      await db.orm.public.TaskCommentAttachment.where({
        commentId: currentCommentId!,
      }).all(),
    ).toHaveLength(5);
  });

  it("requires authentication and denies users without project access", async () => {
    const url = `/api/tasks/${taskId}/comments/${currentCommentId}/attachments`;
    expect((await request(app).post(url)).status).toBe(401);
    expect(
      (
        await request(app).get(
          `/api/tasks/${taskId}/comments/${currentCommentId}/attachments/1`,
        )
      ).status,
    ).toBe(401);
    expect((await upload(outsiderAgent, currentCommentId!)).status).toBe(404);
    expect(
      (
        await outsiderAgent.get(
          `/api/tasks/${taskId}/comments/${currentCommentId}/attachments/1`,
        )
      ).status,
    ).toBe(404);
    expect(
      await db.orm.public.TaskCommentAttachment.where({
        commentId: currentCommentId!,
      }).all(),
    ).toHaveLength(0);
  });

  it("allows the author to delete an attachment and removes its file", async () => {
    const created = await upload(ownerAgent, currentCommentId!);
    const attachmentId = created.body.attachments[0].id as number;
    const record = await db.orm.public.TaskCommentAttachment.where({
      id: attachmentId,
    }).first();
    expect(record).not.toBeNull();
    const storage = getTaskCommentImageStorage();
    expect(await storage.exists(record!.storageKey)).toBe(true);
    const priorDeleteActivities = await db.orm.public.TaskActivity.where({
      taskId,
      field: "attachments",
    }).all();

    const deleted = await ownerAgent.delete(
      `/api/tasks/${taskId}/comments/${currentCommentId}/attachments/${attachmentId}`,
    );
    expect(deleted.status).toBe(204);
    expect(await storage.exists(record!.storageKey)).toBe(false);
    expect(
      await db.orm.public.TaskCommentAttachment.where({ id: attachmentId }).first(),
    ).toBeNull();
    const attachmentActivities = await db.orm.public.TaskActivity.where({
      taskId,
      field: "attachments",
    }).all();
    expect(attachmentActivities).toHaveLength(priorDeleteActivities.length + 1);
    const deleteActivity = await db.orm.public.TaskActivity.where({
      taskId,
      field: "attachments",
    }).orderBy((activity) => activity.id.desc()).first();
    expect(deleteActivity).toMatchObject({
      actorId: ownerId,
      action: "UPDATED",
      description: "Deleted an image attachment",
    });
  });

  it("prevents a different project member from deleting another author's attachment", async () => {
    const created = await upload(memberAgent, currentCommentId!);
    const attachmentId = created.body.attachments[0].id as number;
    const record = await db.orm.public.TaskCommentAttachment.where({
      id: attachmentId,
    }).first();
    const storage = getTaskCommentImageStorage();

    const denied = await memberAgent.delete(
      `/api/tasks/${taskId}/comments/${currentCommentId}/attachments/${attachmentId}`,
    );
    expect(denied.status).toBe(403);
    expect(await storage.exists(record!.storageKey)).toBe(true);
    expect(
      await db.orm.public.TaskCommentAttachment.where({ id: attachmentId }).first(),
    ).not.toBeNull();
  });

  it("removes attachment records and files when the comment is deleted", async () => {
    const created = await upload(ownerAgent, currentCommentId!);
    const attachmentId = created.body.attachments[0].id as number;
    const record = await db.orm.public.TaskCommentAttachment.where({
      id: attachmentId,
    }).first();
    const storage = getTaskCommentImageStorage();

    const deleted = await ownerAgent.delete(
      `/api/tasks/${taskId}/comments/${currentCommentId}`,
    );
    expect(deleted.status).toBe(204);
    expect(await storage.exists(record!.storageKey)).toBe(false);
    expect(
      await db.orm.public.TaskCommentAttachment.where({ id: attachmentId }).first(),
    ).toBeNull();
    const deletionActivity = await db.orm.public.TaskActivity.where({
      taskId,
      field: "attachments",
      description: "Removed 1 image with a deleted comment",
    }).orderBy((activity) => activity.id.desc()).first();
    expect(deletionActivity).toMatchObject({
      actorId: ownerId,
      action: "UPDATED",
    });
  });
});
