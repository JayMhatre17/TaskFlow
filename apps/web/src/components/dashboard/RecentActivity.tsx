"use client";

import {
  Activity,
  ArrowRightLeft,
  CalendarDays,
  CheckCircle2,
  FileText,
  Flag,
  FolderKanban,
  Image as ImageIcon,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import EmptyState from "@/components/states/EmptyState";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/queries/useAuth";
import type { DashboardActivity } from "@/lib/api/dashboard.api";
import { formatUserInContext } from "@/lib/user-display";

type ActivityFilter = "all" | "owned";
type ActivityGroup = "Today" | "Yesterday" | "Earlier";

const PAGE_SIZE = 5;
const relativeTimeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const dateKeyInAppZone = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
};

const formatRelativeTime = (value: string) => {
  const seconds = (new Date(value).getTime() - Date.now()) / 1000;
  const absoluteSeconds = Math.abs(seconds);
  if (absoluteSeconds < 60) return relativeTimeFormat.format(Math.round(seconds), "seconds");
  if (absoluteSeconds < 3600) return relativeTimeFormat.format(Math.round(seconds / 60), "minutes");
  if (absoluteSeconds < 86400) return relativeTimeFormat.format(Math.round(seconds / 3600), "hours");
  if (absoluteSeconds < 604800) return relativeTimeFormat.format(Math.round(seconds / 86400), "days");
  return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

const getActivityGroup = (value: string): ActivityGroup => {
  const todayKey = dateKeyInAppZone(new Date());
  const yesterday = new Date(`${todayKey}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const eventKey = dateKeyInAppZone(new Date(value));

  if (eventKey === todayKey) return "Today";
  if (eventKey === dateKeyInAppZone(yesterday)) return "Yesterday";
  return "Earlier";
};

const statusLabel = (value: string | null) =>
  value?.replaceAll("_", " ").toLocaleLowerCase() ?? "an unknown status";

const activityDateLabel = (value: string | null) => {
  if (!value) return "no due date";
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
};

const describeActivity = (activity: DashboardActivity) => {
  if (!activity.task) {
    switch (activity.action) {
      case "CREATED": return "created this project";
      case "DELETED": return "moved this project to Deleted Items";
      case "RESTORED": return "restored this project";
      case "OWNER_CHANGED": return "changed the project owner";
      case "UPDATED":
        if (activity.field === "status") {
          return `changed project status from ${activity.oldValue ?? "unknown"} to ${activity.newValue ?? "unknown"}`;
        }
        if (activity.field === "name") return "renamed this project";
        if (activity.field === "dueDate") {
          return `changed the project due date from ${activityDateLabel(activity.oldValue)} to ${activityDateLabel(activity.newValue)}`;
        }
        if (activity.field === "startDate") {
          return `changed the project start date from ${activityDateLabel(activity.oldValue)} to ${activityDateLabel(activity.newValue)}`;
        }
        return activity.field ? `updated the project ${activity.field}` : "updated this project";
      default: return activity.description ?? "updated this project";
    }
  }

  switch (activity.action) {
    case "CREATED": return "created this task";
    case "STATUS_CHANGED":
      if (activity.newValue === "COMPLETED") return "completed this task";
      if (activity.oldValue === "COMPLETED") return "reopened this task";
      return `changed status from ${statusLabel(activity.oldValue)} to ${statusLabel(activity.newValue)}`;
    case "PRIORITY_CHANGED":
      return `changed priority from ${statusLabel(activity.oldValue)} to ${statusLabel(activity.newValue)}`;
    case "DUE_DATE_CHANGED":
      return `changed the due date from ${activityDateLabel(activity.oldValue)} to ${activityDateLabel(activity.newValue)}`;
    case "DELETED": return "deleted this task";
    case "RESTORED": return "restored this task";
    case "CLOSED": return "closed this task";
    case "REOPENED": return "reopened this task";
    case "COMMENT_ADDED": return "commented on this task";
    case "COMMENT_UPDATED": return "edited a comment";
    case "COMMENT_DELETED": return "deleted a comment";
    case "UPDATED":
      switch (activity.field) {
        case "title": return "updated the task title";
        case "description": return "updated the task description";
        case "projectId": return "moved this task to another project";
        case "assignee": return activity.description ?? "updated the assignee";
        case "attachments": return activity.description ?? "updated task images";
        default: return activity.field ? `updated the task ${activity.field}` : "updated this task";
      }
    default: return activity.description ?? "updated this task";
  }
};

const getActivityIcon = (activity: DashboardActivity): LucideIcon => {
  if (!activity.task) {
    if (activity.action === "CREATED") return Plus;
    if (activity.action === "DELETED") return Trash2;
    if (activity.action === "RESTORED") return RotateCcw;
    if (activity.action === "OWNER_CHANGED") return UserRound;
    if (activity.action === "UPDATED") return Pencil;
    return FolderKanban;
  }

  if (activity.action === "CREATED") return Plus;
  if (activity.action === "STATUS_CHANGED") return activity.newValue === "COMPLETED" ? CheckCircle2 : RotateCcw;
  if (activity.action === "CLOSED") return CheckCircle2;
  if (activity.action === "REOPENED" || activity.action === "RESTORED") return RotateCcw;
  if (activity.action === "DELETED") return Trash2;
  if (activity.action.startsWith("COMMENT_")) return MessageSquare;
  if (activity.action === "DUE_DATE_CHANGED") return CalendarDays;
  if (activity.action === "PRIORITY_CHANGED") return Flag;
  if (activity.field === "assignee") return UserRound;
  if (activity.field === "attachments") return ImageIcon;
  if (activity.field === "description") return FileText;
  if (activity.action === "UPDATED" && activity.field === "projectId") return ArrowRightLeft;
  if (activity.action === "UPDATED") return Pencil;
  return Activity;
};

const getInitials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase() || "?";

const RecentActivity = ({ activities }: { activities: DashboardActivity[] }) => {
  const currentUserQuery = useCurrentUser();
  const currentUserId = currentUserQuery.data?.user.id;
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const filteredActivities = (() => {
    if (filter === "owned") {
      return activities.filter((activity) => currentUserId !== undefined && activity.project.ownerId === currentUserId);
    }
    return activities;
  })();

  const groups = (() => {
    const grouped = new Map<ActivityGroup, DashboardActivity[]>();
    for (const activity of filteredActivities.slice(0, visibleCount)) {
      const group = getActivityGroup(activity.createdAt);
      grouped.set(group, [...(grouped.get(group) ?? []), activity]);
    }
    return [...grouped.entries()];
  })();

  const changeFilter = (nextFilter: ActivityFilter) => {
    setFilter(nextFilter);
    setVisibleCount(PAGE_SIZE);
  };

  return (
    <section className="min-w-0 rounded-xl border bg-card p-5">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Activity className="size-4" aria-hidden="true" />
            </span>
            <h2 className="font-semibold text-foreground">Recent Activity</h2>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Updates from projects you own or actively belong to. Showing the latest 10 events.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1 rounded-lg border bg-muted/50 p-1" aria-label="Filter activity">
          <button
            type="button"
            aria-pressed={filter === "all"}
            onClick={() => changeFilter("all")}
            className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${filter === "all" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            All Activity
          </button>
          <button
            type="button"
            aria-pressed={filter === "owned"}
            disabled={currentUserQuery.data?.user.id === undefined}
            onClick={() => changeFilter("owned")}
            className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${filter === "owned" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            My Projects
          </button>
        </div>
      </div>

      <div className="mt-5 border-t pt-4">
        {groups.length === 0 ? (
          <EmptyState
            iconType="inbox"
            title="No activity yet"
            description={filter === "owned" ? "Activity from projects you own will appear here." : "Project and task changes will appear here."}
          />
        ) : (
          <div className="space-y-6">
            {groups.map(([label, groupActivities]) => (
              <section key={label} aria-label={label}>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</h3>
                <ol className="space-y-1">
                  {groupActivities.map((activity) => {
                    const actor = formatUserInContext(
                      activity.actor?.id ?? null,
                      activity.actor,
                      currentUserQuery.data?.user.id,
                    );
                    const initialsSource = activity.actor?.name?.trim()
                      ? activity.actor.name
                      : actor;
                    const Icon = getActivityIcon(activity);
                    const destination = activity.task ? `/tasks/${activity.task.id}` : `/projects/${activity.project.id}`;
                    const context = activity.task ? `${activity.task.title} · ${activity.project.name}` : activity.project.name;

                    return (
                      <li key={activity.id}>
                        <Link
                          href={destination}
                          aria-label={`${actor} ${describeActivity(activity)} · ${context}`}
                          className="group flex min-w-0 gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full border bg-background text-muted-foreground" aria-hidden="true">
                            <Icon className="size-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary" aria-hidden="true">
                                {getInitials(initialsSource)}
                              </span>
                              <span className="font-medium text-foreground">{actor}</span>
                              <span className="min-w-0 break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">
                                {describeActivity(activity)}
                              </span>
                            </span>
                            <span className="mt-1 block truncate text-sm text-foreground/90 group-hover:text-primary">
                              {activity.task ? (
                                <>
                                  <span className="font-medium">{activity.task.title}</span>
                                  <span className="text-muted-foreground"> in {activity.project.name}</span>
                                </>
                              ) : (
                                <span className="font-medium">{activity.project.name}</span>
                              )}
                            </span>
                            <time
                              dateTime={activity.createdAt}
                              title={new Date(activity.createdAt).toLocaleString("en-IN", { dateStyle: "full", timeStyle: "short" })}
                              className="mt-1 block text-xs text-muted-foreground"
                            >
                              {formatRelativeTime(activity.createdAt)}
                            </time>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
            {visibleCount < filteredActivities.length && (
              <div className="flex justify-center pt-1">
                <Button type="button" variant="outline" size="sm" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}>
                  Show next 5 events
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export default RecentActivity;
