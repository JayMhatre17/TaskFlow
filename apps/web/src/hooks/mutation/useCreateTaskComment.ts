import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createTaskComment, type TaskCommentContentInput } from "@/lib/api/task.api";
import { taskActivityQueryKeys } from "@/hooks/queries/useTaskActivities";
import { taskCommentQueryKeys } from "@/hooks/queries/useTaskComments";
import { notificationQueryKeys } from "@/hooks/queries/useNotifications";

type CreateTaskCommentInput = {
  taskId: number;
  content: TaskCommentContentInput;
};

export const useCreateTaskComment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ taskId, content }: CreateTaskCommentInput) => createTaskComment(taskId, content),
    onSuccess: async (_result, { taskId }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: taskCommentQueryKeys.list(taskId),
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
