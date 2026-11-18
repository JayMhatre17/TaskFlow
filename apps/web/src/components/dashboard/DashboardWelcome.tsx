"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { FolderPlus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/queries/useAuth";

const subscribeToDate = () => () => undefined;
const getTodayLabel = () => new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
}).format(new Date());
const getServerDateLabel = () => "";

const DashboardWelcome = () => {
  const currentUser = useCurrentUser();
  const dateLabel = useSyncExternalStore(subscribeToDate, getTodayLabel, getServerDateLabel);
  const userName = currentUser.data?.user.name?.trim().split(/\s+/)[0] || "there";

  return (
    <header className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-medium text-primary">{dateLabel || "Your workspace"}</p>
        <h1 className="mt-1 text-2xl font-bold text-foreground sm:text-3xl">Good to see you, {userName}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Here’s a clear view of your work and the projects you’re moving forward.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/tasks/new">
          <Button><Plus aria-hidden="true" />Create Task</Button>
        </Link>
        <Link href="/projects/create">
          <Button variant="outline"><FolderPlus aria-hidden="true" />Create Project</Button>
        </Link>
      </div>
    </header>
  );
};

export default DashboardWelcome;
