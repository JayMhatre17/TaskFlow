import Link from "next/link";
import { ArrowRight, CalendarClock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import EmptyState from "@/components/states/EmptyState";
import type { DashboardPriorityTask } from "@/lib/api/dashboard.api";

const statuses: Record<number, string> = {
  1: "To Do",
  2: "In Progress",
  3: "In Review",
  4: "Completed",
};
const priorities: Record<number, string> = {
  1: "Low",
  2: "Medium",
  3: "High",
  4: "Urgent",
};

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

const dayNumber = (dateKey: string) => {
  const [year, month, day] = dateKey.slice(0, 10).split("-").map(Number);
  return Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1) / 86_400_000;
};

const formatDueDate = (dueDate: string | null) => {
  if (!dueDate) return "No due date";
  const today = dateKeyInAppZone(new Date());
  const due = dueDate.slice(0, 10);
  const difference = dayNumber(due) - dayNumber(today);
  if (difference < 0) return `Overdue by ${Math.abs(difference)} ${Math.abs(difference) === 1 ? "day" : "days"}`;
  if (difference === 0) return "Due today";
  if (difference === 1) return "Due tomorrow";
  if (difference <= 7) return `Due in ${difference} days`;
  return `Due ${new Date(`${due}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short" })}`;
};

const getInitials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase() || "?";

const PriorityTasks = ({ tasks }: { tasks: DashboardPriorityTask[] }) => (
  <section className="min-w-0 rounded-xl border bg-card p-5">
    <div className="flex min-w-0 items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-semibold text-foreground">Priority Tasks</h2>
        <p className="mt-1 text-sm text-muted-foreground">Deadlines first, then the work that needs attention.</p>
      </div>
      <Link href="/tasks?dashboardFilter=myTasks" className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        View all <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </div>

    <div className="mt-4 divide-y">
      {tasks.length === 0 ? (
        <EmptyState iconType="tasks" title="Nothing needs attention" description="Assigned tasks that are due soon will appear here." />
      ) : tasks.map((task) => {
        const dueLabel = formatDueDate(task.dueDate);
        const overdue = dueLabel.startsWith("Overdue");
        return (
          <Link
            key={task.id}
            href={`/tasks/${task.id}`}
            className="group block min-w-0 rounded-md px-2 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex min-w-0 items-start justify-between gap-3">
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium text-foreground [overflow-wrap:anywhere] group-hover:text-primary">{task.title}</span>
                <span className="mt-1 block truncate text-sm text-muted-foreground">{task.project.name}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5" aria-label={`Assigned to ${task.assignee?.name ?? "Unassigned"}`}>
                {task.assignee ? (
                  <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary" title={task.assignee.name}>
                    {getInitials(task.assignee.name)}
                  </span>
                ) : (
                  <span className="flex size-7 items-center justify-center rounded-full bg-muted text-xs text-muted-foreground" title="Unassigned">—</span>
                )}
              </span>
            </div>
            <span className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
              <Badge variant={task.status === 2 ? "default" : "outline"}>{statuses[task.status] ?? "Unknown"}</Badge>
              <Badge variant={task.priority >= 3 ? "secondary" : "outline"}>{priorities[task.priority] ?? "Normal"}</Badge>
              <span className={`inline-flex items-center gap-1 text-xs ${overdue ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                <CalendarClock className="size-3.5" aria-hidden="true" />{dueLabel}
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  </section>
);

export default PriorityTasks;
