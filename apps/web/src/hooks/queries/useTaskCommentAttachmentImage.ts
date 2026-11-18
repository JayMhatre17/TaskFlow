import { useQuery } from "@tanstack/react-query";
import { getTaskCommentAttachmentImage } from "@/lib/api/task.api";

export const taskCommentAttachmentQueryKeys = {
  image: (taskId: number, commentId: number, attachmentId: number) =>
    ["task-comment-attachment-image", taskId, commentId, attachmentId] as const,
};

export const useTaskCommentAttachmentImage = (
  taskId: number,
  commentId: number,
  attachmentId: number,
) =>
  useQuery({
    queryKey: taskCommentAttachmentQueryKeys.image(
      taskId,
      commentId,
      attachmentId,
    ),
    queryFn: () =>
      getTaskCommentAttachmentImage(taskId, commentId, attachmentId),
    enabled:
      Number.isSafeInteger(taskId) && taskId > 0 &&
      Number.isSafeInteger(commentId) && commentId > 0 &&
      Number.isSafeInteger(attachmentId) && attachmentId > 0,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
