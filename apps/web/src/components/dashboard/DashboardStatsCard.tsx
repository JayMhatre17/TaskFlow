import { CalendarDays, CheckCircle, Clock3, ListTodo } from "lucide-react";
import StatsCard from "./StatsCard";
import type { DashboardSummary } from "@/lib/api/dashboard.api";

const DashboardStatsCard = ({ stats }: { stats: DashboardSummary["personalStats"] }) => {
  const cards = [
  {
    label: "My Tasks",
    value: stats.myTasks,
    icon: ListTodo,
    href: "/tasks?dashboardFilter=myTasks",
    description: "Non-deleted tasks assigned to you",
  },
  {
    label: "Overdue",
    value: stats.overdue,
    icon: Clock3,
    href: "/tasks?dashboardFilter=overdue",
    description: "Incomplete tasks past due",
  },
  {
    label: "Due Today",
    value: stats.dueToday,
    icon: CalendarDays,
    href: "/tasks?dashboardFilter=dueToday",
    description: "Incomplete tasks due today",
  },
  {
    label: "Completed",
    value: stats.completedThisMonth,
    icon: CheckCircle,
    href: "/tasks?dashboardFilter=completedThisMonth",
    description: "Completed this month",
  },
];
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {cards.map((stat) => (
        <StatsCard key={stat.label} {...stat} />
      ))}
    </div>
  );
};

export default DashboardStatsCard;
