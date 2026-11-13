import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteTaskComment } from "@/lib/api/task.api";
import { taskActivityQueryKeys } from "@/hooks/queries/useTaskActivities";
import { taskCommentQueryKeys } from "@/hooks/queries/useTaskComments";

type DeleteInput = { taskId: number; commentId: number };

export const useDeleteTaskComment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, commentId }: DeleteInput) =>
      deleteTaskComment(taskId, commentId),
    onSuccess: async (_result, { taskId }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: taskCommentQueryKeys.list(taskId) }),
        queryClient.invalidateQueries({ queryKey: taskActivityQueryKeys.list(taskId) }),
      ]);
    },
  });
};
