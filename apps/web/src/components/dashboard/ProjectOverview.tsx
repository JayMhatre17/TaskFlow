import Link from "next/link";
import { ArrowRight, FolderKanban } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import EmptyState from "@/components/states/EmptyState";
import type { DashboardSummary } from "@/lib/api/dashboard.api";

const ProjectOverview = ({
  overview,
  currentUserId,
}: {
  overview: DashboardSummary["projectOverview"];
  currentUserId?: number;
}) => (
  <section className="min-w-0 rounded-xl border bg-card p-5">
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <FolderKanban className="size-4" aria-hidden="true" />
          </span>
          <h2 className="font-semibold text-foreground">Project Overview</h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {overview.activeProjectCount} active of {overview.projectCount} accessible projects
        </p>
      </div>
      <Link href="/projects" className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        View all <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </div>

    <div className="mt-4 rounded-lg bg-muted/40 p-3">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">Combined completion</span>
        <span className="font-semibold tabular-nums text-foreground">{overview.completionPercentage}%</span>
      </div>
      <div
        className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Combined project completion"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={overview.completionPercentage}
      >
        <span className="block h-full rounded-full bg-primary transition-[width]" style={{ width: `${overview.completionPercentage}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {overview.completedTasks} of {overview.totalTasks} active tasks complete
      </p>
    </div>

    <div className="mt-3 divide-y">
      {overview.projects.length === 0 ? (
        <EmptyState iconType="folder" title="No projects yet" description="Projects you own or join will appear here." />
      ) : overview.projects.map((project) => (
        <Link key={project.id} href={`/projects/${project.id}`} className="block min-w-0 rounded-md px-2 py-3 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <div className="flex min-w-0 items-start justify-between gap-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-foreground">{project.name}</span>
              <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant={project.status === "Active" ? "default" : "secondary"}>{project.status}</Badge>
                <span>{project.ownerId === currentUserId ? "Owned by you" : "Project member"}</span>
              </span>
            </span>
            <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{project.completionPercentage}%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span className="block h-full rounded-full bg-chart-2" style={{ width: `${project.completionPercentage}%` }} />
          </div>
          <span className="mt-1 block text-xs text-muted-foreground">
            {project.completedTasks} of {project.totalTasks} tasks complete
          </span>
        </Link>
      ))}
    </div>
  </section>
);

export default ProjectOverview;
