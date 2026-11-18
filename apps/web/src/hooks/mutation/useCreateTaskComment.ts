import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createTaskComment, type TaskCommentContentInput } from "@/lib/api/task.api";
import { taskActivityQueryKeys } from "@/hooks/queries/useTaskActivities";
import { taskCommentQueryKeys } from "@/hooks/queries/useTaskComments";
import { notificationQueryKeys } from "@/hooks/queries/useNotifications";
import type { TaskCommentsResponse } from "@/lib/api/task.api";

type CreateTaskCommentInput = {
  taskId: number;
  content: TaskCommentContentInput;
};

export const useCreateTaskComment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ taskId, content }: CreateTaskCommentInput) => createTaskComment(taskId, content),
    onSuccess: async (result, { taskId }) => {
      const queryKey = taskCommentQueryKeys.list(taskId);
      const current = queryClient.getQueryData<TaskCommentsResponse>(queryKey);
      const comments = current?.comments ?? [];
      queryClient.setQueryData<TaskCommentsResponse>(queryKey, {
        comments: [
          ...comments.filter((comment) => comment.id !== result.comment.id),
          result.comment,
        ],
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey,
        }),
        queryClient.invalidateQueries({
          queryKey: taskActivityQueryKeys.list(taskId),
        }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: notificationQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: notificationQueryKeys.unreadCount }),
      ]);
    },
  });
};
