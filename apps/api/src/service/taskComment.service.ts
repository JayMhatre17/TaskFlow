import { Temporal } from "@js-temporal/polyfill";
import { ApiError } from "../errors/api.error.js";
import { db } from "../prisma/db.js";
import {
  CreateTaskCommentInput,
  UpdateTaskCommentInput,
} from "../schema/taskComment.schema.js";
import {
  extractRichTextPlainText,
  RichTextDocument,
} from "../schema/rich-text.schema.js";
import { getProjectAccess } from "./projectAccess.service.js";
import { createNotificationsWithClient } from "./notification.service.js";
import {
  removeCommentAttachmentFiles,
  restoreCommentAttachmentFiles,
} from "./taskCommentAttachment.service.js";

type TaskCommentRecord = Awaited<
  ReturnType<typeof db.orm.public.TaskComment.all>
>[number];
type TransactionClient = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type TaskCommentUserSummary = {
  id: number;
  name: string;
  email: string;
};

const getMentionIds = (document: RichTextDocument): number[] => {
  const ids: number[] = [];
  const visit = (block: RichTextDocument["content"][number]) => {
    if (block.type === "paragraph" || block.type === "heading") {
      for (const inline of block.content ?? []) {
        if (inline.type === "mention") ids.push(inline.attrs.id);
      }
    } else if (block.type === "bulletList" || block.type === "orderedList") {
      for (const item of block.content) item.content.forEach(visit);
    } else if (block.type === "blockquote") {
      block.content.forEach(visit);
    } else if (block.type === "table") {
      for (const row of block.content) {
        for (const cell of row.content) cell.content.forEach(visit);
      }
    }
  };
  document.content.forEach(visit);
  return [...new Set(ids)];
};

const setMentionLabels = (
  document: RichTextDocument,
  users: Map<number, TaskCommentUserSummary>,
) => {
  const visit = (block: RichTextDocument["content"][number]) => {
    if (block.type === "paragraph" || block.type === "heading") {
      for (const inline of block.content ?? []) {
        if (inline.type === "mention") {
          inline.attrs.label = users.get(inline.attrs.id)?.name ?? "Former member";
        }
      }
    } else if (block.type === "bulletList" || block.type === "orderedList") {
      for (const item of block.content) item.content.forEach(visit);
    } else if (block.type === "blockquote") {
      block.content.forEach(visit);
    } else if (block.type === "table") {
      for (const row of block.content) {
        for (const cell of row.content) cell.content.forEach(visit);
      }
    }
  };
  document.content.forEach(visit);
};

const getCommentContent = async (
  client: TransactionClient,
  projectId: number,
  projectOwnerId: number,
  data: CreateTaskCommentInput | UpdateTaskCommentInput,
) => {
  if (!data.contentContent) {
    return { content: data.content!.trim(), contentContent: null, mentionIds: [] as number[] };
  }

  const document = data.contentContent as RichTextDocument;
  const mentionIds = getMentionIds(document);
  const users = mentionIds.length
    ? await client.orm.public.User.select("id", "name", "email", "status")
        .where((user) => user.id.in(mentionIds))
        .all()
    : [];
  const activeUsers = users.filter((user) => user.status === "ACTIVE");
  const activeUserById = new Map(
    activeUsers.map(({ id, name, email }) => [id, { id, name, email }]),
  );

  if (mentionIds.length) {
    const memberships = await client.orm.public.ProjectMember.where({
      projectId,
      removedAt: null,
    })
      .where((member) => member.userId.in(mentionIds))
      .all();
    const eligibleIds = new Set([
      projectOwnerId,
      ...memberships.map((membership) => membership.userId),
    ]);

    if (mentionIds.some((id) => !eligibleIds.has(id) || !activeUserById.has(id))) {
      throw new ApiError(
        400,
        "Mentions must reference an active project member or project owner",
      );
    }
  }

  setMentionLabels(document, activeUserById);
  const content = extractRichTextPlainText(document).trim();
  return { content, contentContent: document, mentionIds };
};

const createMentionNotifications = async (
  tx: TransactionClient,
  options: {
    taskId: number;
    projectId: number;
    projectName: string;
    taskTitle: string;
    commentId: number;
    authorId: number;
    authorName: string;
    content: string;
    mentionIds: number[];
  },
) => {
  const previewText = options.content.replace(/\s+/g, " ").trim();
  const preview = Array.from(previewText).slice(0, 160).join("");
  const message = `${options.projectName}: ${preview}${Array.from(previewText).length > 160 ? "…" : ""}`;

  const userIds = options.mentionIds.filter((id) => id !== options.authorId);
  if (!userIds.length) return;
  await createNotificationsWithClient(tx, {
    userIds,
    type: "TASK_COMMENTED",
    title: `${options.authorName} mentioned you in a comment on '${options.taskTitle}'`,
    message,
    taskId: options.taskId,
    projectId: options.projectId,
    commentId: options.commentId,
  });
};

const attachCommentIdentities = async (comments: TaskCommentRecord[]) => {
  const commentIds = comments.map((comment) => comment.id);
  const authorIds = comments.flatMap((comment) =>
    comment.authorId === null ? [] : [comment.authorId],
  );
  const mentionIds = comments.flatMap((comment) =>
    comment.contentContent === null
      ? []
      : getMentionIds(comment.contentContent as unknown as RichTextDocument),
  );
  const ids = [...new Set([...authorIds, ...mentionIds])];
  const users = ids.length
    ? await db.orm.public.User.select("id", "name", "email", "status")
        .where((user) => user.id.in(ids))
        .all()
    : [];
  const summaries = new Map<number, TaskCommentUserSummary>(
    users
      .filter((user) => user.status !== "DELETED")
      .map(({ id, name, email }) => [id, { id, name, email }]),
  );
  const attachments = commentIds.length
    ? await db.orm.public.TaskCommentAttachment.where((attachment) =>
        attachment.commentId.in(commentIds),
      ).orderBy((attachment) => attachment.createdAt.asc()).all()
    : [];
  const attachmentsByComment = new Map<number, typeof attachments>();
  for (const attachment of attachments) {
    const current = attachmentsByComment.get(attachment.commentId) ?? [];
    current.push(attachment);
    attachmentsByComment.set(attachment.commentId, current);
  }

  return comments.map((comment) => {
    const document = comment.contentContent
      ? (comment.contentContent as unknown as RichTextDocument)
      : null;
    if (document) setMentionLabels(document, summaries);
    const commentMentionIds = document ? getMentionIds(document) : [];

    return {
      ...comment,
      contentContent: document,
      author:
        comment.authorId === null
          ? null
          : (summaries.get(comment.authorId) ?? null),
      mentions: commentMentionIds.flatMap((id) => {
        const summary = summaries.get(id);
        return summary ? [summary] : [];
      }),
      attachments: (attachmentsByComment.get(comment.id) ?? []).map(
        ({ storageKey: _storageKey, ...attachment }) => attachment,
      ),
    };
  });
};

const getAccessibleTaskContext = async (taskId: number, userId: number) => {
  const task = await db.orm.public.Task.where({ id: taskId }).first();

  if (!task || task.deletedAt !== null) {
    throw new ApiError(404, "Task not found");
  }

  const access = await getProjectAccess(task.projectId, userId);
  if (!access) throw new ApiError(404, "Task not found");
  return { task, access };
};

export const getAccessibleTask = async (taskId: number, userId: number) =>
  (await getAccessibleTaskContext(taskId, userId)).task;

export const getTaskComments = async (taskId: number, userId: number) => {
  await getAccessibleTask(taskId, userId);
  const comments = await db.orm.public.TaskComment.where({
    taskId,
    deletedAt: null,
  })
    .orderBy((comment) => comment.createdAt.asc())
    .all();
  return attachCommentIdentities(comments);
};

export const createTaskComment = async (
  taskId: number,
  data: CreateTaskCommentInput,
  userId: number,
) => {
  const { task, access } = await getAccessibleTaskContext(taskId, userId);

  const comment = await db.transaction(async (tx) => {
    const content = await getCommentContent(tx, access.project.id, access.project.ownerId, data);
    const { mentionIds, ...persistedContent } = content;
    const created = await tx.orm.public.TaskComment.create({
      taskId,
      authorId: userId,
      ...persistedContent,
    });
    await tx.orm.public.TaskActivity.create({
      taskId,
      actorId: userId,
      action: "COMMENT_ADDED",
      field: "content",
      description: "Added a comment",
    });
    const author = await tx.orm.public.User.where({ id: userId }).first();
    if (author && mentionIds.length) {
      await createMentionNotifications(tx, {
        taskId,
        projectId: access.project.id,
        projectName: access.project.name,
        taskTitle: task.title,
        commentId: created.id,
        authorId: userId,
        authorName: author.name,
        content: content.content,
        mentionIds,
      });
    }
    return created;
  });

  return (await attachCommentIdentities([comment]))[0];
};

export const updateTaskComment = async (
  taskId: number,
  commentId: number,
  data: UpdateTaskCommentInput,
  userId: number,
) => {
  const comment = await db.orm.public.TaskComment.where({
    id: commentId,
    taskId,
    deletedAt: null,
  }).first();
  if (!comment) throw new ApiError(404, "Comment not found");

  const { task, access } = await getAccessibleTaskContext(taskId, userId);
  if (comment.authorId !== userId) {
    throw new ApiError(403, "You can only edit your own comments");
  }

  const updated = await db.transaction(async (tx) => {
    const current = await tx.orm.public.TaskComment.where({
      id: commentId,
      taskId,
      deletedAt: null,
    }).first();
    if (!current || current.updatedAt !== comment.updatedAt) return null;

    const content = await getCommentContent(tx, access.project.id, access.project.ownerId, data);
    const { mentionIds, ...persistedContent } = content;
    if (
      current.content === persistedContent.content &&
      JSON.stringify(current.contentContent ?? null) ===
        JSON.stringify(persistedContent.contentContent ?? null)
    ) {
      return current;
    }
    const previousMentionIds = current.contentContent
      ? getMentionIds(current.contentContent as unknown as RichTextDocument)
      : [];
    const newlyMentionedIds = mentionIds.filter((id) => !previousMentionIds.includes(id));
    const result = await tx.orm.public.TaskComment.where({
      id: commentId,
      taskId,
      deletedAt: null,
      updatedAt: current.updatedAt,
    }).update({
      ...persistedContent,
      updatedAt: Temporal.Now.instant().toString(),
    });
    if (!result) return null;
    await tx.orm.public.TaskActivity.create({
      taskId,
      actorId: userId,
      action: "COMMENT_UPDATED",
      field: "content",
      description: "Updated a comment",
    });
    const author = await tx.orm.public.User.where({ id: userId }).first();
    if (author && newlyMentionedIds.length) {
      await createMentionNotifications(tx, {
        taskId,
        projectId: access.project.id,
        projectName: access.project.name,
        taskTitle: task.title,
        commentId,
        authorId: userId,
        authorName: author.name,
        content: content.content,
        mentionIds: newlyMentionedIds,
      });
    }
    return result;
  });
  return updated ? (await attachCommentIdentities([updated]))[0] : null;
};

export const deleteTaskComment = async (
  taskId: number,
  commentId: number,
  userId: number,
) => {
  const comment = await db.orm.public.TaskComment.where({
    id: commentId,
    taskId,
    deletedAt: null,
  }).first();
  if (!comment) throw new ApiError(404, "Comment not found");

  const { access } = await getAccessibleTaskContext(taskId, userId);
  if (comment.authorId !== userId && access.role !== "OWNER") {
    throw new ApiError(403, "You can only delete your own comments");
  }

  const cleanup = await removeCommentAttachmentFiles(commentId);
  try {
    const deleted = await db.transaction(async (tx) => {
      const deletedAt = Temporal.Now.instant().toString();
      const deleted = await tx.orm.public.TaskComment.where({
        id: commentId,
        taskId,
        deletedAt: null,
      }).update({ deletedAt, updatedAt: deletedAt });
      if (!deleted) return null;
      await tx.orm.public.TaskCommentAttachment.where({ commentId }).deleteAll();
      if (cleanup.attachments.length > 0) {
        await tx.orm.public.TaskActivity.create({
          taskId,
          actorId: userId,
          action: "UPDATED",
          field: "attachments",
          description: `Removed ${cleanup.attachments.length} image${cleanup.attachments.length === 1 ? "" : "s"} with a deleted comment`,
        });
      }
      await tx.orm.public.TaskActivity.create({
        taskId,
        actorId: userId,
        action: "COMMENT_DELETED",
        field: "content",
        description: "Deleted a comment",
      });
      return deleted;
    });
    if (!deleted) {
      const remainingAttachments = await db.orm.public.TaskCommentAttachment.where({
        commentId,
      }).all();
      if (remainingAttachments.length) {
        await restoreCommentAttachmentFiles(cleanup.snapshots);
      }
    }
    return deleted;
  } catch (error) {
    await restoreCommentAttachmentFiles(cleanup.snapshots);
    throw error;
  }
};
