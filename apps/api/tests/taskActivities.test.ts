import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { Temporal } from "@js-temporal/polyfill";
import app from "../src/app";
import { db } from "../src/prisma/db";
import { createUser } from "../src/service/auth.service";
import { createSession } from "../src/service/session.service";
import { authenticatedRequestWithSession } from "./helpers/auth.helper";

const userIds: number[] = [];
const projectIds: number[] = [];
const taskIds: number[] = [];

describe("Task Activity API", () => {
  let ownerId: number;
  let memberId: number;
  let outsiderId: number;
  let taskId: number;

  let ownerApi: ReturnType<typeof authenticatedRequestWithSession>;
  let memberApi: ReturnType<typeof authenticatedRequestWithSession>;
  let outsiderApi: ReturnType<typeof authenticatedRequestWithSession>;

  beforeAll(async () => {
    // Create users
    const owner = await createUser(
      "Activity API Owner",
      `activity-api-owner-${Date.now()}@example.com`,
      "TestPassword123!",
    );

    const member = await createUser(
      "Activity API Member",
      `activity-api-member-${Date.now()}@example.com`,
      "TestPassword123!",
    );

    const outsider = await createUser(
      "Activity API Outsider",
      `activity-api-outsider-${Date.now()}@example.com`,
      "TestPassword123!",
    );

    ownerId = owner.id;
    memberId = member.id;
    outsiderId = outsider.id;

    userIds.push(ownerId, memberId, outsiderId);

    // Create authenticated sessions
    const ownerSession = await createSession(ownerId);
    const memberSession = await createSession(memberId);
    const outsiderSession = await createSession(outsiderId);

    ownerApi = authenticatedRequestWithSession(ownerSession.id);
    memberApi = authenticatedRequestWithSession(memberSession.id);
    outsiderApi = authenticatedRequestWithSession(outsiderSession.id);

    // Create project
    const project = await db.orm.public.Project.create({
      name: `Task Activity API Project ${Date.now()}`,
      description: "Project for task activity API tests",
      status: "Active",
      startDate: Temporal.Instant.from("2026-01-01T00:00:00Z"),
      dueDate: Temporal.Instant.from("2026-12-31T00:00:00Z"),
      ownerId,
    });

    projectIds.push(project.id);

    // Add an active project member
    await db.orm.public.ProjectMember.create({
      projectId: project.id,
      userId: memberId,
      addedById: ownerId,
      joinedAt: new Date().toISOString(),
      removedAt: null,
    });

    // Create task
    const task = await db.orm.public.Task.create({
      title: "Task Activity API Test",
      description: "Testing activity retrieval through the API",
      status: 1,
      priority: 2,
      projectId: project.id,
      creatorId: ownerId,
    });

    taskId = task.id;
    taskIds.push(taskId);

    // Seed activities with different timestamps
    await db.orm.public.TaskActivity.create({
      taskId,
      actorId: ownerId,
      action: "CREATED",
      description: "Created task",
      createdAt: Temporal.Instant.from("2026-01-01T10:00:00Z").toString(),
    });

    await db.orm.public.TaskActivity.create({
      taskId,
      actorId: ownerId,
      action: "STATUS_CHANGED",
      field: "status",
      oldValue: "Todo",
      newValue: "In Progress",
      description: "Changed status",
      createdAt: Temporal.Instant.from("2026-01-02T10:00:00Z").toString(),
    });
  });

  afterAll(async () => {
    // Remove dependent records first
    for (const id of taskIds) {
      await db.orm.public.TaskActivity.where({
        taskId: id,
      }).deleteAll();

      await db.orm.public.TaskComment.where({
        taskId: id,
      }).deleteAll();

      await db.orm.public.TaskAssignmentHistory.where({
        taskId: id,
      }).deleteAll();
    }

    for (const id of taskIds) {
      await db.orm.public.Task.where({ id }).deleteAll();
    }

    for (const id of projectIds) {
      await db.orm.public.ProjectMember.where({
        projectId: id,
      }).deleteAll();
    }

    for (const id of projectIds) {
      await db.orm.public.Project.where({ id }).deleteAll();
    }

    for (const id of userIds) {
      await db.orm.public.Session.where({
        userId: id,
      }).deleteAll();
    }

    for (const id of userIds) {
      await db.orm.public.User.where({ id }).deleteAll();
    }
  });

  it("allows the project owner to retrieve task activities", async () => {
    const response = await ownerApi.get(`/api/tasks/${taskId}/activities`);

    expect(response.status).toBe(200);
    expect(response.body.activities).toHaveLength(2);

    expect(
      response.body.activities.map(
        (activity: { action: string }) => activity.action,
      ),
    ).toContain("CREATED");

    expect(
      response.body.activities.map(
        (activity: { action: string }) => activity.action,
      ),
    ).toContain("STATUS_CHANGED");
  });

  it("allows an active project member to retrieve task activities", async () => {
    const response = await memberApi.get(`/api/tasks/${taskId}/activities`);

    expect(response.status).toBe(200);
    expect(response.body.activities).toHaveLength(2);
  });

  it("denies a non-member access to task activities", async () => {
    const response = await outsiderApi.get(`/api/tasks/${taskId}/activities`);

    expect(response.status).toBe(404);
  });

  it("returns activities newest first", async () => {
    const response = await ownerApi.get(`/api/tasks/${taskId}/activities`);

    expect(response.status).toBe(200);

    const activities = response.body.activities;

    expect(activities[0].action).toBe("STATUS_CHANGED");
    expect(activities[1].action).toBe("CREATED");

    expect(
      Temporal.Instant.compare(
        Temporal.Instant.from(activities[0].createdAt),
        Temporal.Instant.from(activities[1].createdAt),
      ),
    ).toBeGreaterThan(0);
  });

  it("returns bounded cursor pages in chronological order without overlapping entries", async () => {
    const firstPage = await ownerApi
      .get(`/api/tasks/${taskId}/activities`)
      .query({ limit: 1 });
    const secondPage = await ownerApi
      .get(`/api/tasks/${taskId}/activities`)
      .query({ limit: 1, cursor: firstPage.body.pagination.nextCursor });

    expect(firstPage.status).toBe(200);
    expect(firstPage.body.activities).toHaveLength(1);
    expect(firstPage.body.pagination).toMatchObject({
      limit: 1,
      hasMore: true,
    });
    expect(firstPage.body.pagination.nextCursor).toEqual(expect.any(String));
    expect(secondPage.status).toBe(200);
    expect(secondPage.body.activities).toHaveLength(1);
    expect(secondPage.body.pagination).toMatchObject({
      limit: 1,
      hasMore: false,
      nextCursor: null,
    });
    expect(firstPage.body.activities[0].id).not.toBe(secondPage.body.activities[0].id);
    expect(firstPage.body.activities[0].action).toBe("STATUS_CHANGED");
    expect(secondPage.body.activities[0].action).toBe("CREATED");
  });

  it("rejects invalid activity pagination parameters", async () => {
    const response = await ownerApi
      .get(`/api/tasks/${taskId}/activities`)
      .query({ cursor: "not a cursor", limit: 101 });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe("Invalid query parameters");
  });

  it("rejects a malformed but syntactically valid cursor", async () => {
    const response = await ownerApi
      .get(`/api/tasks/${taskId}/activities`)
      .query({ cursor: Buffer.from("not-json").toString("base64url") });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe("Invalid activity cursor");
  });

  it("returns safe actor identity and hides deleted actors", async () => {
    const response = await ownerApi.get(`/api/tasks/${taskId}/activities`);
    expect(response.status).toBe(200);
    expect(response.body.activities[0].actor).toEqual({
      id: ownerId,
      name: "Activity API Owner",
      email: expect.stringMatching(/@example\.com$/),
    });
    expect(Object.keys(response.body.activities[0].actor).sort()).toEqual([
      "email",
      "id",
      "name",
    ]);

    const historicalActivity = await db.orm.public.TaskActivity.create({
      taskId,
      actorId: outsiderId,
      action: "UPDATED",
      description: "Historical actor check",
    });
    await db.orm.public.User.where({ id: outsiderId }).update({
      status: "DELETED",
    });

    try {
      const deletedActorResponse = await ownerApi.get(
        `/api/tasks/${taskId}/activities`,
      );
      const activity = deletedActorResponse.body.activities.find(
        (item: { id: number }) => item.id === historicalActivity.id,
      );
      expect(activity.actorId).toBe(outsiderId);
      expect(activity.actor).toBeNull();
    } finally {
      await db.orm.public.User.where({ id: outsiderId }).update({
        status: "ACTIVE",
      });
    }
  });

  it("returns 404 when the task does not exist", async () => {
    const response = await ownerApi.get("/api/tasks/2000000000/activities");

    expect(response.status).toBe(404);
  });

  it("returns 404 when the task is soft-deleted", async () => {
    const existingTask = await db.orm.public.Task.where({
      id: taskId,
    }).first();

    expect(existingTask).not.toBeNull();

    const deletedTask = await db.orm.public.Task.create({
      title: "Deleted Activity API Test",
      description: "Testing deleted task activity access",
      status: 1,
      priority: 2,
      projectId: existingTask!.projectId,
      creatorId: ownerId,
    });

    taskIds.push(deletedTask.id);

    await db.orm.public.Task.where({
      id: deletedTask.id,
    }).update({
      deletedAt: Temporal.Now.instant().toString(),
      deletedById: ownerId,
    });

    const response = await ownerApi.get(
      `/api/tasks/${deletedTask.id}/activities`,
    );

    expect(response.status).toBe(404);
  });

  it("returns 401 when the request is unauthenticated", async () => {
    const response = await request(app).get(`/api/tasks/${taskId}/activities`);

    expect(response.status).toBe(401);
  });

  it("returns 400 for an invalid task ID", async () => {
    const response = await ownerApi.get("/api/tasks/invalid/activities");

    expect(response.status).toBe(400);
  });
});
