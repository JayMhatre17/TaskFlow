import { apiRequest } from "./client";
import type { TaskActivityAction } from "./task.api";

export type DashboardActor = { id: number; name: string };

export type DashboardActivity = {
  id: string;
  action: TaskActivityAction | "OWNER_CHANGED";
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
  description: string | null;
  createdAt: string;
  actor: DashboardActor | null;
  project: { id: number; name: string; ownerId: number };
  task: { id: number; title: string } | null;
};

export type DashboardSummary = {
  stats: {
    activeProjects: number;
    openTasks: number;
    completedTasks: number;
    overdueTasks: number;
  };
  taskStatusCounts: {
    todo: number;
    inProgress: number;
    inReview: number;
    completed: number;
  };
  personalStats: {
    myTasks: number;
    overdue: number;
    dueToday: number;
    completedThisMonth: number;
  };
  myTaskStatusCounts: {
    todo: number;
    inProgress: number;
    inReview: number;
    completed: number;
    total: number;
  };
  priorityTasks: DashboardPriorityTask[];
  projectOverview: {
    projectCount: number;
    activeProjectCount: number;
    totalTasks: number;
    completedTasks: number;
    completionPercentage: number;
    projects: DashboardProjectOverview[];
  };
  recentActivity: DashboardActivity[];
};

export type DashboardPriorityTask = {
  id: number;
  title: string;
  status: number;
  priority: number;
  dueDate: string | null;
  updatedAt: string;
  project: { id: number; name: string };
  assignee: { id: number; name: string; email: string } | null;
};

export type DashboardProjectOverview = {
  id: number;
  name: string;
  status: "Active" | "On Hold";
  ownerId: number;
  totalTasks: number;
  completedTasks: number;
  completionPercentage: number;
};

export const getDashboardSummary = () =>
  apiRequest<DashboardSummary>({
    method: "GET",
    path: "/api/dashboard/summary",
  });
