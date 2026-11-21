import { afterEach, describe, expect, it } from "vitest";
import { Temporal } from "@js-temporal/polyfill";
import { db } from "../src/prisma/db.js";
import { createUser } from "../src/service/auth.service.js";
import { createSession } from "../src/service/session.service.js";
import { authenticatedRequestWithSession } from "./helpers/auth.helper.js";

const richTextImage = (id: number) => ({
  version: 1,
  type: "doc",
  content: [{ type: "image", attrs: { src: `/api/description-images/${id}`, alt: "diagram" } }],
});

const externalImageDocument = {
  version: 1,
  type: "doc",
  content: [{ type: "image", attrs: { src: "https://cdn.example.com/diagram.png", alt: "external" } }],
};

describe("DescriptionImage API association integration", () => {
  const cleanups: Array<{ label: string; run: () => Promise<void> }> = [];

  const registerCleanup = (label: string, run: () => Promise<void>) => {
    cleanups.push({ label, run });
  };

  const createTrackedAuth = async () => {
    const user = await createUser(
      "API Test User",
      `api-test-${Date.now()}-${Math.random()}@example.com`,
      "password123",
    );
    registerCleanup(`user ${user.id}`, async () => {
      await db.orm.public.User.where({ id: user.id }).deleteAll();
    });

    const session = await createSession(user.id);
    registerCleanup(`session ${session.id}`, async () => {
      await db.orm.public.Session.where({ id: session.id }).deleteAll();
    });

    return { user, session };
  };

  const registerProjectCleanup = (projectId: number) => {
    // Actions are registered in reverse dependency order because afterEach
    // runs this list backwards.
    registerCleanup(`project ${projectId}`, async () => {
      await db.orm.public.Project.where({ id: projectId }).deleteAll();
    });
    registerCleanup(`project ${projectId} activities`, async () => {
      await db.orm.public.ProjectActivity.where({ projectId }).deleteAll();
    });
    registerCleanup(`project ${projectId} membership history`, async () => {
      await db.orm.public.ProjectMembershipHistory.where({ projectId }).deleteAll();
    });
    registerCleanup(`project ${projectId} members`, async () => {
      await db.orm.public.ProjectMember.where({ projectId }).deleteAll();
    });
    registerCleanup(`project ${projectId} invitations`, async () => {
      await db.orm.public.ProjectInvitation.where({ projectId }).deleteAll();
    });
    registerCleanup(`project ${projectId} description images`, async () => {
      await db.orm.public.DescriptionImage.where({ projectId }).deleteAll();
      await db.orm.public.DescriptionImage.where({ draftProjectId: projectId }).deleteAll();
    });
  };

  const registerTaskCleanup = (taskId: number) => {
    registerCleanup(`task ${taskId}`, async () => {
      await db.orm.public.Task.where({ id: taskId }).deleteAll();
    });
    registerCleanup(`task ${taskId} activity`, async () => {
      await db.orm.public.TaskActivity.where({ taskId }).deleteAll();
    });
    registerCleanup(`task ${taskId} assignment history`, async () => {
      await db.orm.public.TaskAssignmentHistory.where({ taskId }).deleteAll();
    });
    registerCleanup(`task ${taskId} comments`, async () => {
      await db.orm.public.TaskComment.where({ taskId }).deleteAll();
    });
    registerCleanup(`task ${taskId} description images`, async () => {
      await db.orm.public.DescriptionImage.where({ taskId }).deleteAll();
      await db.orm.public.DescriptionImage.where({ draftTaskId: taskId }).deleteAll();
    });
  };

  afterEach(async () => {
    const failures: string[] = [];
    for (const cleanup of cleanups.splice(0).reverse()) {
      try {
        await cleanup.run();
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Unknown cleanup error";
        failures.push(`${cleanup.label}: ${detail}`);
      }
    }
    if (failures.length > 0) {
      throw new Error(`DescriptionImage fixture cleanup failed:\n${failures.join("\n")}`);
    }
  });

  it("associates and orphans Project description images transactionally, and restores only same-Project images", async () => {
    const auth = await createTrackedAuth();
    const api = authenticatedRequestWithSession(auth.session.id);
    const projectResponse = await api.post("/api/projects").send({
      name: `[TEST] description image project ${Date.now()}`,
      description: "Initial",
      status: "Active",
      startDate: "2026-01-01",
      dueDate: "2026-12-31",
    });
    const projectId = projectResponse.body.id as number | undefined;
    if (typeof projectId === "number") registerProjectCleanup(projectId);
    expect(projectResponse.status).toBe(201);
    if (typeof projectId !== "number") throw new Error("Project fixture response did not include an ID");
    expect(projectId).toEqual(expect.any(Number));
    const image = await db.orm.public.DescriptionImage.create({
      target: "PROJECT", state: "DRAFT", storageKey: `test-description-project-${Date.now()}-${Math.random()}.png`,
      projectId: null, taskId: null, draftProjectId: projectId, draftTaskId: null,
      uploadedById: auth.user.id, originalFilename: "test.png", mimeType: "image/png",
      sizeBytes: 68, draftExpiresAt: Temporal.Now.instant().add({ hours: 24 }).toString(), orphanedAt: null,
    });
    registerCleanup(`description image ${image.id}`, async () => {
      await db.orm.public.DescriptionImage.where({ id: image.id }).deleteAll();
    });

    const attach = await api.patch(`/api/projects/${projectId}`).send({ descriptionContent: richTextImage(image.id) });
    expect(attach.status).toBe(200);
    expect(await db.orm.public.DescriptionImage.where({ id: image.id }).first()).toMatchObject({
      state: "ATTACHED", projectId, taskId: null, draftProjectId: null, draftTaskId: null,
      draftExpiresAt: null, orphanedAt: null,
    });

    const remove = await api.patch(`/api/projects/${projectId}`).send({ descriptionContent: null });
    expect(remove.status).toBe(200);
    expect(await db.orm.public.DescriptionImage.where({ id: image.id }).first()).toMatchObject({
      state: "ORPHANED", projectId, taskId: null, orphanedAt: expect.any(String),
    });

    const restore = await api.patch(`/api/projects/${projectId}`).send({ descriptionContent: richTextImage(image.id) });
    expect(restore.status).toBe(200);
    expect(await db.orm.public.DescriptionImage.where({ id: image.id }).first()).toMatchObject({ state: "ATTACHED", projectId, orphanedAt: null });
  });

  it("derives Task upload context and rejects cross-Task, cross-Project, and expired drafts without changing descriptions", async () => {
    const auth = await createTrackedAuth();
    const api = authenticatedRequestWithSession(auth.session.id);
    const createProject = (name: string) => api.post("/api/projects").send({
      name, description: "", status: "Active", startDate: "2026-01-01", dueDate: "2026-12-31",
    });
    const projectA = await createProject(`[TEST] image context A ${Date.now()}`);
    const projectAId = projectA.body.id as number | undefined;
    if (typeof projectAId === "number") registerProjectCleanup(projectAId);
    const projectB = await createProject(`[TEST] image context B ${Date.now()}`);
    const projectBId = projectB.body.id as number | undefined;
    if (typeof projectBId === "number") registerProjectCleanup(projectBId);
    expect(projectA.status).toBe(201);
    expect(projectB.status).toBe(201);
    if (typeof projectAId !== "number" || typeof projectBId !== "number") {
      throw new Error("Project fixture response did not include an ID");
    }
    const taskA = await api.post("/api/tasks").send({ title: "Task A", status: "TODO", priority: "LOW", projectId: projectAId });
    const taskAId = taskA.body.id as number | undefined;
    if (typeof taskAId === "number") registerTaskCleanup(taskAId);
    const taskB = await api.post("/api/tasks").send({ title: "Task B", status: "TODO", priority: "LOW", projectId: projectAId });
    const taskBId = taskB.body.id as number | undefined;
    if (typeof taskBId === "number") registerTaskCleanup(taskBId);
    expect(taskA.status).toBe(201);
    expect(taskB.status).toBe(201);
    if (typeof taskAId !== "number" || typeof taskBId !== "number") {
      throw new Error("Task fixture response did not include an ID");
    }

    const draft = await db.orm.public.DescriptionImage.create({
      target: "TASK", state: "DRAFT", storageKey: `test-description-task-${Date.now()}-${Math.random()}.png`,
      projectId: null, taskId: null, draftProjectId: projectA.body.id, draftTaskId: taskA.body.id,
      uploadedById: auth.user.id, originalFilename: "test.png", mimeType: "image/png", sizeBytes: 68,
      draftExpiresAt: Temporal.Now.instant().add({ hours: 24 }).toString(), orphanedAt: null,
    });
    registerCleanup(`description image ${draft.id}`, async () => {
      await db.orm.public.DescriptionImage.where({ id: draft.id }).deleteAll();
    });

    const crossTask = await api.patch(`/api/tasks/${taskBId}`).send({ descriptionContent: richTextImage(draft.id) });
    expect(crossTask.status).toBe(400);
    expect((await db.orm.public.Task.where({ id: taskBId }).first())?.descriptionContent).toBeNull();
    expect((await db.orm.public.DescriptionImage.where({ id: draft.id }).first())?.state).toBe("DRAFT");

    const crossProjectTask = await api.post("/api/tasks").send({ title: "Task C", status: "TODO", priority: "LOW", projectId: projectBId });
    const crossProjectTaskId = crossProjectTask.body.id as number | undefined;
    if (typeof crossProjectTaskId === "number") registerTaskCleanup(crossProjectTaskId);
    expect(crossProjectTask.status).toBe(201);
    if (typeof crossProjectTaskId !== "number") throw new Error("Task fixture response did not include an ID");
    const crossProject = await api.patch(`/api/tasks/${crossProjectTaskId}`).send({ descriptionContent: richTextImage(draft.id) });
    expect(crossProject.status).toBe(400);

    await db.orm.public.DescriptionImage.where({ id: draft.id }).update({ draftExpiresAt: "2020-01-01T00:00:00Z" });
    const expired = await api.patch(`/api/tasks/${taskAId}`).send({ descriptionContent: richTextImage(draft.id) });
    expect(expired.status).toBe(400);
    expect((await db.orm.public.DescriptionImage.where({ id: draft.id }).first())?.state).toBe("DRAFT");
  });

  it("keeps HTTPS image descriptions compatible on Project and Task create/update", async () => {
    const auth = await createTrackedAuth();
    const api = authenticatedRequestWithSession(auth.session.id);
    const project = await api.post("/api/projects").send({
      name: `[TEST] external image project ${Date.now()}`, descriptionContent: externalImageDocument,
      status: "Active", startDate: "2026-01-01", dueDate: "2026-12-31",
    });
    const projectId = project.body.id as number | undefined;
    if (typeof projectId === "number") registerProjectCleanup(projectId);
    expect(project.status).toBe(201);
    if (typeof projectId !== "number") throw new Error("Project fixture response did not include an ID");
    const task = await api.post("/api/tasks").send({
      title: `[TEST] external image task ${Date.now()}`, descriptionContent: externalImageDocument,
      status: "TODO", priority: "LOW", projectId: project.body.id,
    });
    const taskId = task.body.id as number | undefined;
    if (typeof taskId === "number") registerTaskCleanup(taskId);
    expect(task.status).toBe(201);
    if (typeof taskId !== "number") throw new Error("Task fixture response did not include an ID");
    const updated = await api.patch(`/api/tasks/${taskId}`).send({ descriptionContent: externalImageDocument });
    expect(updated.status).toBe(200);
  });
});
