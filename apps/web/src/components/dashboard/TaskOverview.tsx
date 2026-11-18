import Link from "next/link";
import EmptyState from "@/components/states/EmptyState";
import type { DashboardSummary } from "@/lib/api/dashboard.api";

const statusRows = [
  { label: "To Do", filter: "TODO", key: "todo", color: "bg-chart-1" },
  { label: "In Progress", filter: "IN_PROGRESS", key: "inProgress", color: "bg-chart-2" },
  { label: "In Review", filter: "IN_REVIEW", key: "inReview", color: "bg-chart-3" },
  { label: "Completed", filter: "COMPLETED", key: "completed", color: "bg-chart-4" },
] as const;

const TaskOverview = ({ counts }: { counts: DashboardSummary["myTaskStatusCounts"] }) => (
  <section className="min-w-0 rounded-xl border bg-card p-5">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h2 className="font-semibold text-foreground">My Work</h2>
        <p className="mt-1 text-sm text-muted-foreground">Your assigned tasks by status.</p>
      </div>
      <div className="text-right">
        <p className="text-2xl font-semibold tabular-nums text-foreground">{counts.total}</p>
        <p className="text-xs text-muted-foreground">Total tasks</p>
      </div>
    </div>

    {counts.total === 0 ? (
      <div className="mt-5 border-t pt-4">
        <EmptyState iconType="tasks" title="No assigned tasks" description="Tasks assigned to you will appear here." />
      </div>
    ) : (
      <>
        <div className="mt-6 flex h-2.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${counts.total} assigned tasks by status`}>
          {statusRows.map((row) => {
            const value = counts[row.key];
            if (!value) return null;
            return <span key={row.key} className={`${row.color} h-full`} style={{ width: `${(value / counts.total) * 100}%` }} title={`${row.label}: ${value}`} />;
          })}
        </div>
        <ul className="mt-4 grid grid-cols-1 gap-1 sm:grid-cols-2">
          {statusRows.map((row) => (
            <li key={row.key}>
              <Link
                href={`/tasks?dashboardFilter=myTasks&status=${row.filter}`}
                className="flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                  <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${row.color}`} />
                  <span className="truncate">{row.label}</span>
                </span>
                <span className="font-semibold tabular-nums text-foreground">{counts[row.key]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </>
    )}
  </section>
);

export default TaskOverview;
