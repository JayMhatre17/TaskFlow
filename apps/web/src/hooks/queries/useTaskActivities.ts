import { useInfiniteQuery } from "@tanstack/react-query";
import {
  getTaskActivities,
  TASK_ACTIVITY_PAGE_SIZE,
} from "@/lib/api/task.api";

export const taskActivityQueryKeys = {
  all: ["task-activities"] as const,
  list: (taskId: number) => ["task-activities", taskId] as const,
};

export const useTaskActivities = (taskId: number) =>
  useInfiniteQuery({
    queryKey: taskActivityQueryKeys.list(taskId),
    queryFn: ({ pageParam }) =>
      getTaskActivities(taskId, pageParam ?? undefined, TASK_ACTIVITY_PAGE_SIZE),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.pagination.nextCursor ?? undefined,
    enabled: Number.isSafeInteger(taskId) && taskId > 0,
  });
