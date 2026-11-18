import { Router } from "express";
import {
  assignTaskController,
  createTaskController,
  deleteTaskController,
  getTaskActivitiesController,
  getTaskByIdController,
  getTasksController,
  getDeletedTasksController,
  restoreTaskController,
  updateTaskController,
} from "../controllers/task.controller.js";
import { requireAuth } from "../middlewares/require-auth.middleware.js";
import {
  createTaskCommentController,
  deleteTaskCommentController,
  getTaskCommentsController,
  updateTaskCommentController,
} from "../controllers/taskComment.controller.js";
import {
  authorizeCommentAttachmentAccess,
  createTaskCommentAttachmentsController,
  deleteTaskCommentAttachmentController,
  getTaskCommentAttachmentController,
} from "../controllers/taskCommentAttachment.controller.js";
import { uploadCommentImages } from "../middlewares/comment-image-upload.middleware.js";

const router = Router();

router.use(requireAuth);

router.get("/", getTasksController);
router.get("/deleted", getDeletedTasksController);

router.post("/", createTaskController);

router.patch("/:taskId/assignment", assignTaskController);

router.get("/:taskId/comments", getTaskCommentsController);

router.post("/:taskId/comments", createTaskCommentController);

router.post(
  "/:taskId/comments/:commentId/attachments",
  authorizeCommentAttachmentAccess,
  uploadCommentImages,
  createTaskCommentAttachmentsController,
);

router.get(
  "/:taskId/comments/:commentId/attachments/:attachmentId",
  authorizeCommentAttachmentAccess,
  getTaskCommentAttachmentController,
);

router.delete(
  "/:taskId/comments/:commentId/attachments/:attachmentId",
  authorizeCommentAttachmentAccess,
  deleteTaskCommentAttachmentController,
);

router.patch("/:taskId/comments/:commentId", updateTaskCommentController);

router.delete("/:taskId/comments/:commentId", deleteTaskCommentController);

router.get("/:id", getTaskByIdController);

router.patch("/:id", updateTaskController);

router.delete("/:id", deleteTaskController);

router.patch("/:id/restore", restoreTaskController);

router.get("/:id/activities", getTaskActivitiesController);

export default router;
