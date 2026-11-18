import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateTaskComment, type TaskCommentContentInput } from "@/lib/api/task.api";
import { taskActivityQueryKeys } from "@/hooks/queries/useTaskActivities";
import { taskCommentQueryKeys } from "@/hooks/queries/useTaskComments";
import { notificationQueryKeys } from "@/hooks/queries/useNotifications";

type UpdateInput = {
  taskId: number;
  commentId: number;
  content: TaskCommentContentInput;
};

export const useUpdateTaskComment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, commentId, content }: UpdateInput) =>
      updateTaskComment(taskId, commentId, content),
    onSuccess: async (_result, { taskId }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: taskCommentQueryKeys.list(taskId) }),
        queryClient.invalidateQueries({ queryKey: taskActivityQueryKeys.list(taskId) }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: notificationQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: notificationQueryKeys.unreadCount }),
      ]);
    },
  });
};
