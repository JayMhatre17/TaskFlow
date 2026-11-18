import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteTaskCommentAttachment } from "@/lib/api/task.api";
import { taskCommentAttachmentQueryKeys } from "@/hooks/queries/useTaskCommentAttachmentImage";
import { taskCommentQueryKeys } from "@/hooks/queries/useTaskComments";
import { taskActivityQueryKeys } from "@/hooks/queries/useTaskActivities";
import type { TaskCommentsResponse } from "@/lib/api/task.api";

type DeleteInput = {
  taskId: number;
  commentId: number;
  attachmentId: number;
};

export const useDeleteTaskCommentAttachment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ taskId, commentId, attachmentId }: DeleteInput) =>
      deleteTaskCommentAttachment(taskId, commentId, attachmentId),
    onSuccess: async (_result, { taskId, commentId, attachmentId }) => {
      const queryKey = taskCommentQueryKeys.list(taskId);
      queryClient.setQueryData<TaskCommentsResponse>(queryKey, (current) => {
        if (!current) return current;
        return {
          comments: current.comments.map((comment) =>
            comment.id === commentId
              ? {
                  ...comment,
                  attachments: (comment.attachments ?? []).filter(
                    (attachment) => attachment.id !== attachmentId,
                  ),
                }
              : comment,
          ),
        };
      });
      queryClient.removeQueries({
        queryKey: taskCommentAttachmentQueryKeys.image(
          taskId,
          commentId,
          attachmentId,
        ),
      });
      await queryClient.invalidateQueries({
        queryKey,
      });
      await queryClient.invalidateQueries({ queryKey: taskActivityQueryKeys.list(taskId) });
      await queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
    },
  });
};
