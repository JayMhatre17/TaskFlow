import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteTaskComment } from "@/lib/api/task.api";
import { taskActivityQueryKeys } from "@/hooks/queries/useTaskActivities";
import { taskCommentQueryKeys } from "@/hooks/queries/useTaskComments";
import { taskCommentAttachmentQueryKeys } from "@/hooks/queries/useTaskCommentAttachmentImage";
import type { TaskCommentsResponse } from "@/lib/api/task.api";

type DeleteInput = { taskId: number; commentId: number };

export const useDeleteTaskComment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, commentId }: DeleteInput) =>
      deleteTaskComment(taskId, commentId),
    onSuccess: async (_result, { taskId, commentId }) => {
      const comments = queryClient.getQueryData<TaskCommentsResponse>(
        taskCommentQueryKeys.list(taskId),
      );
      const deletedComment = comments?.comments.find(
        (comment) => comment.id === commentId,
      );
      deletedComment?.attachments.forEach((attachment) => {
        queryClient.removeQueries({
          queryKey: taskCommentAttachmentQueryKeys.image(
            taskId,
            commentId,
            attachment.id,
          ),
        });
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: taskCommentQueryKeys.list(taskId) }),
        queryClient.invalidateQueries({ queryKey: taskActivityQueryKeys.list(taskId) }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
      ]);
    },
  });
};
