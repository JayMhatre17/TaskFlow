"use client";

import DashboardStatsCard from "./DashboardStatsCard";
import DashboardWelcome from "./DashboardWelcome";
import PriorityTasks from "./PriorityTasks";
import ProjectOverview from "./ProjectOverview";
import RecentActivity from "./RecentActivity";
import TaskOverview from "./TaskOverview";
import ErrorState from "@/components/states/ErrorState";
import { useCurrentUser } from "@/hooks/queries/useAuth";
import { useDashboardSummary } from "@/hooks/queries/useDashboardSummary";

const DashboardLoading = () => (
  <div className="space-y-6" aria-label="Loading dashboard" role="status">
    <span className="sr-only">Loading your dashboard…</span>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="h-28 animate-pulse rounded-xl border bg-card p-4">
          <div className="h-3 w-24 rounded bg-muted" />
          <div className="mt-5 h-7 w-14 rounded bg-muted" />
        </div>
      ))}
    </div>
    <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-2">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="min-h-64 animate-pulse rounded-xl border bg-card p-5">
          <div className="h-4 w-40 rounded bg-muted" />
          <div className="mt-6 h-2 w-full rounded bg-muted" />
          <div className="mt-6 space-y-4">
            <div className="h-10 rounded bg-muted/70" />
            <div className="h-10 rounded bg-muted/70" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export default function DashboardContent() {
  const summary = useDashboardSummary();
  const currentUser = useCurrentUser();

  return (
    <div className="min-w-0 space-y-6">
      <DashboardWelcome />
      {summary.isPending ? (
        <DashboardLoading />
      ) : summary.isError ? (
        <ErrorState
          title="Couldn’t load your dashboard"
          description="Please check your connection and try again."
          onRetry={() => void summary.refetch()}
        />
      ) : (
        <>
          <DashboardStatsCard stats={summary.data.personalStats} />
          <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-2">
            <TaskOverview counts={summary.data.myTaskStatusCounts} />
            <PriorityTasks tasks={summary.data.priorityTasks} />
          </div>
          <div className="grid min-w-0 grid-cols-1 items-start gap-6 xl:grid-cols-2">
            <ProjectOverview
              overview={summary.data.projectOverview}
              currentUserId={currentUser.data?.user.id}
            />
            <RecentActivity activities={summary.data.recentActivity} />
          </div>
        </>
      )}
    </div>
  );
}
