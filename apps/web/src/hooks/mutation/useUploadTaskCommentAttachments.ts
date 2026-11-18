import { useMutation, useQueryClient } from "@tanstack/react-query";
import { uploadTaskCommentAttachments } from "@/lib/api/task.api";
import { taskCommentQueryKeys } from "@/hooks/queries/useTaskComments";
import { taskActivityQueryKeys } from "@/hooks/queries/useTaskActivities";
import type { TaskCommentsResponse } from "@/lib/api/task.api";

type UploadInput = {
  taskId: number;
  commentId: number;
  files: File[];
};

export const useUploadTaskCommentAttachments = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ taskId, commentId, files }: UploadInput) =>
      uploadTaskCommentAttachments(taskId, commentId, files),
    onSuccess: async (result, { taskId, commentId }) => {
      const queryKey = taskCommentQueryKeys.list(taskId);
      queryClient.setQueryData<TaskCommentsResponse>(queryKey, (current) => {
        if (!current) return current;
        return {
          comments: current.comments.map((comment) => {
            if (comment.id !== commentId) return comment;
            const attachments = comment.attachments ?? [];
            const existingIds = new Set(attachments.map((attachment) => attachment.id));
            return {
              ...comment,
              attachments: [
                ...attachments,
                ...result.attachments.filter((attachment) => !existingIds.has(attachment.id)),
              ],
            };
          }),
        };
      });
      await queryClient.invalidateQueries({
        queryKey,
      });
      await queryClient.invalidateQueries({ queryKey: taskActivityQueryKeys.list(taskId) });
      await queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
    },
  });
};
