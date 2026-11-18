"use client";

import {
  Activity,
  CalendarDays,
  CheckCircle2,
  FileText,
  Flag,
  Image as ImageIcon,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  RefreshCw,
  Trash2,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useMemo } from "react";
import { useCurrentUser } from "@/hooks/queries/useAuth";
import { useTaskActivities } from "@/hooks/queries/useTaskActivities";
import EmptyState from "@/components/states/EmptyState";
import ErrorState from "@/components/states/ErrorState";
import LoadingState from "@/components/states/LoadingState";
import { Button } from "@/components/ui/button";
import { formatUserInContext } from "@/lib/user-display";
import type { TaskActivity } from "@/lib/api/task.api";

const relativeTimeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

const getRelativeTime = (timestamp: string) => {
  const difference = (new Date(timestamp).getTime() - Date.now()) / 1000;
  const absolute = Math.abs(difference);
  if (absolute < 60) return relativeTimeFormat.format(Math.round(difference), "seconds");
  if (absolute < 60 * 60) return relativeTimeFormat.format(Math.round(difference / 60), "minutes");
  if (absolute < 60 * 60 * 24) return relativeTimeFormat.format(Math.round(difference / 3600), "hours");
  if (absolute < 60 * 60 * 24 * 7) return relativeTimeFormat.format(Math.round(difference / 86400), "days");
  return new Date(timestamp).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

const getExactTime = (timestamp: string) =>
  new Date(timestamp).toLocaleString("en-IN", {
    dateStyle: "full",
    timeStyle: "short",
  });

const localDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const getDateGroup = (timestamp: string) => {
  const eventDate = new Date(timestamp);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const key = localDateKey(eventDate);
  if (key === localDateKey(today)) return "Today";
  if (key === localDateKey(yesterday)) return "Yesterday";
  return eventDate.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

const formatDateValue = (value: string | null) => {
  if (!value) return "no due date";
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

const describeActivity = (activity: TaskActivity) => {
  switch (activity.action) {
    case "CREATED": return "created this task";
    case "STATUS_CHANGED": {
      if (activity.newValue === "Completed" && activity.oldValue !== "Completed") return "completed this task";
      if (activity.oldValue === "Completed" && activity.newValue !== "Completed") return "reopened this task";
      return `changed status from ${activity.oldValue ?? "unknown"} to ${activity.newValue ?? "unknown"}`;
    }
    case "PRIORITY_CHANGED":
      return `changed priority from ${activity.oldValue ?? "unknown"} to ${activity.newValue ?? "unknown"}`;
    case "DUE_DATE_CHANGED":
      return `changed the due date from ${formatDateValue(activity.oldValue)} to ${formatDateValue(activity.newValue)}`;
    case "DELETED": return "deleted this task";
    case "RESTORED": return "restored this task";
    case "CLOSED": return "closed this task";
    case "REOPENED": return "reopened this task";
    case "COMMENT_ADDED": return "added a comment";
    case "COMMENT_UPDATED": return "edited a comment";
    case "COMMENT_DELETED": return "deleted a comment";
    case "UPDATED":
      switch (activity.field) {
        case "title": return "updated the task title";
        case "description": return "updated the task description";
        case "projectId": return "moved this task to another project";
        case "assignee": return activity.description ?? "updated the assignee";
        case "attachments": return activity.description ?? "updated task images";
        default: return "updated this task";
      }
    default: return "updated this task";
  }
};

const getActivityIcon = (activity: TaskActivity): LucideIcon => {
  if (activity.action === "CREATED") return Plus;
  if (activity.action === "STATUS_CHANGED") return activity.newValue === "Completed" ? CheckCircle2 : RefreshCw;
  if (activity.action === "CLOSED") return CheckCircle2;
  if (activity.action === "REOPENED") return RefreshCw;
  if (activity.action === "DELETED") return Trash2;
  if (activity.action === "RESTORED") return RotateCcw;
  if (activity.action.startsWith("COMMENT_")) return MessageSquare;
  if (activity.action === "DUE_DATE_CHANGED") return CalendarDays;
  if (activity.action === "PRIORITY_CHANGED") return Flag;
  if (activity.field === "assignee") return UserRound;
  if (activity.field === "attachments") return ImageIcon;
  if (activity.field === "description") return FileText;
  if (activity.action === "UPDATED") return Pencil;
  return Activity;
};

const TaskActivitySection = ({ taskId }: { taskId: number }) => {
  const activitiesQuery = useTaskActivities(taskId);
  const currentUserQuery = useCurrentUser();
  const groups = useMemo(() => {
    const pages = activitiesQuery.data?.pages ?? [];
    const unique = new Map<number, TaskActivity>();
    for (const activity of pages.flatMap((page) => page.activities)) {
      if (!unique.has(activity.id)) unique.set(activity.id, activity);
    }
    const activities = [...unique.values()].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id - a.id,
    );
    const grouped = new Map<string, TaskActivity[]>();
    for (const activity of activities) {
      const label = getDateGroup(activity.createdAt);
      grouped.set(label, [...(grouped.get(label) ?? []), activity]);
    }
    return [...grouped.entries()];
  }, [activitiesQuery.data]);

  return (
    <section className="min-w-0 rounded-xl border bg-card p-6">
      <div>
        <h2 className="text-lg font-semibold">Activity</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A chronological history of changes to this task.
        </p>
      </div>

      <div className="mt-5 border-t pt-5">
        {activitiesQuery.isPending ? (
          <LoadingState message="Loading activity..." />
        ) : activitiesQuery.isError && !activitiesQuery.data ? (
          <ErrorState
            title="Failed to load activity"
            description={activitiesQuery.error.message}
            onRetry={() => void activitiesQuery.refetch()}
          />
        ) : groups.length === 0 ? (
          <EmptyState
            iconType="inbox"
            title="No activity yet"
            description="Changes to this task will appear here."
          />
        ) : (
          <div className="space-y-7">
            {groups.map(([date, activities]) => (
              <section key={date} aria-label={date}>
                <h3 className="mb-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{date}</h3>
                <ol className="space-y-5">
                  {activities.map((activity, index) => {
                    const actorName = formatUserInContext(
                      activity.actorId,
                      activity.actor,
                      currentUserQuery.data?.user.id,
                    );
                    const Icon = getActivityIcon(activity);
                    const initials = actorName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase() || "?";

                    return (
                      <li key={activity.id} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3">
                        <div className="relative flex justify-center">
                          <span className="z-10 flex size-8 items-center justify-center rounded-full border bg-muted text-muted-foreground">
                            <Icon className="size-4" aria-hidden="true" />
                          </span>
                          {index < activities.length - 1 && (
                            <span aria-hidden="true" className="absolute bottom-[-1.5rem] top-8 w-px bg-border" />
                          )}
                        </div>
                        <div className="min-w-0 pb-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                              {initials}
                            </span>
                            <span className="font-medium text-foreground">{actorName}</span>
                            <span className="min-w-0 break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">
                              {describeActivity(activity)}
                            </span>
                          </div>
                          <time
                            dateTime={activity.createdAt}
                            title={getExactTime(activity.createdAt)}
                            aria-label={getExactTime(activity.createdAt)}
                            className="ml-8 mt-1 block text-xs text-muted-foreground"
                          >
                            {getRelativeTime(activity.createdAt)}
                          </time>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
            {activitiesQuery.isFetchNextPageError && (
              <p role="alert" className="text-sm text-destructive">Older activity could not be loaded.</p>
            )}
            {activitiesQuery.hasNextPage && (
              <div className="flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={activitiesQuery.isFetchingNextPage}
                  onClick={() => void activitiesQuery.fetchNextPage()}
                >
                  {activitiesQuery.isFetchingNextPage ? "Loading older activity..." : "Load older activity"}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export default TaskActivitySection;
