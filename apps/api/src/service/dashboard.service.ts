import { Temporal } from "@js-temporal/polyfill";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { TASK_STATUS } from "../constants/task.constants.js";
import { db } from "../prisma/db.js";
import { getDashboardDateWindow } from "../utils/dashboard-date.js";

const RECENT_ITEMS_LIMIT = 5;
const RECENT_ACTIVITY_LIMIT = 10;
const PRIORITY_TASK_LIMIT = 7;

export const getDashboardSummary = async (userId: number) => {
  const [ownedProjects, memberships] = await Promise.all([
    db.orm.public.Project.select("id").where({ ownerId: userId }).all(),
    db.orm.public.ProjectMember.select("projectId").where({ userId, removedAt: null }).all(),
  ]);
  const projectIds = [
    ...new Set([
      ...ownedProjects.map((project) => project.id),
      ...memberships.map((membership) => membership.projectId),
    ]),
  ];

  const projects = projectIds.length
    ? await db.orm.public.Project.select("id", "name", "ownerId", "status", "updatedAt")
        .where((project) =>
          or(...projectIds.map((projectId) => project.id.eq(projectId))),
        )
        .where({ deletedAt: null })
        .all()
    : [];
  const activeProjectIds = projects.map((project) => project.id);

  const baseTasks = activeProjectIds.length
    ? db.orm.public.Task.where((task) =>
        task.projectId.in(activeProjectIds),
      ).where({ deletedAt: null })
    : null;
  const personalTasks = baseTasks?.where({ assigneeId: userId }) ?? null;
  const dateWindow = getDashboardDateWindow();
  const incompleteTasks = (tasks: typeof db.orm.public.Task) =>
    tasks.where((task) =>
      or(
        task.status.eq(TASK_STATUS.TODO),
        task.status.eq(TASK_STATUS.IN_PROGRESS),
        task.status.eq(TASK_STATUS.IN_REVIEW),
      ),
    );

  const countTasks = async (query: typeof db.orm.public.Task) => {
    const result = await query.aggregate((aggregate) => ({
      total: aggregate.count(),
    }));
    return result.total;
  };

  const emptyCounts = {
    todo: 0,
    inProgress: 0,
    inReview: 0,
    completed: 0,
  };
  const [activeProjects, todo, inProgress, inReview, completed, overdue,
    myTasks, myTodo, myInProgress, myInReview, myCompleted, myOverdue, myDueToday,
    allTaskGroups, completedTaskGroups, completedThisMonth, priorityTasks] =
    await Promise.all([
      activeProjectIds.length
        ? db.orm.public.Project.where((project) =>
            or(...activeProjectIds.map((projectId) => project.id.eq(projectId))),
          )
            .where({ status: "Active", deletedAt: null })
            .aggregate((aggregate) => ({ total: aggregate.count() }))
            .then((result) => result.total)
        : Promise.resolve(0),
      baseTasks ? countTasks(baseTasks.where({ status: TASK_STATUS.TODO })) : 0,
      baseTasks
        ? countTasks(baseTasks.where({ status: TASK_STATUS.IN_PROGRESS }))
        : 0,
      baseTasks
        ? countTasks(baseTasks.where({ status: TASK_STATUS.IN_REVIEW }))
        : 0,
      baseTasks
        ? countTasks(baseTasks.where({ status: TASK_STATUS.COMPLETED }))
        : 0,
      baseTasks
        ? countTasks(incompleteTasks(baseTasks).where((task) =>
            task.dueDate.lt(dateWindow.dueTodayStart),
          ))
        : 0,
      personalTasks ? countTasks(personalTasks) : 0,
      personalTasks ? countTasks(personalTasks.where({ status: TASK_STATUS.TODO })) : 0,
      personalTasks ? countTasks(personalTasks.where({ status: TASK_STATUS.IN_PROGRESS })) : 0,
      personalTasks ? countTasks(personalTasks.where({ status: TASK_STATUS.IN_REVIEW })) : 0,
      personalTasks ? countTasks(personalTasks.where({ status: TASK_STATUS.COMPLETED })) : 0,
      personalTasks
        ? countTasks(incompleteTasks(personalTasks).where((task) =>
            task.dueDate.lt(dateWindow.dueTodayStart),
          ))
        : 0,
      personalTasks
        ? countTasks(
            incompleteTasks(personalTasks).where((task) =>
              and(
                task.dueDate.gte(dateWindow.dueTodayStart),
                task.dueDate.lt(dateWindow.dueTomorrowStart),
              ),
            ),
          )
        : 0,
      baseTasks
        ? baseTasks.groupBy("projectId").aggregate((aggregate) => ({
            total: aggregate.count(),
          }))
        : Promise.resolve([]),
      baseTasks
        ? baseTasks
            .where({ status: TASK_STATUS.COMPLETED })
            .groupBy("projectId")
            .aggregate((aggregate) => ({ total: aggregate.count() }))
        : Promise.resolve([]),
      getCompletedThisMonthCount(userId, activeProjectIds, dateWindow.monthStartInstant, dateWindow.nextMonthStartInstant),
      getPriorityTasks(personalTasks, projects, dateWindow),
    ]);

  const taskStatusCounts = baseTasks
    ? { todo, inProgress, inReview, completed }
    : emptyCounts;
  const openTasks = todo + inProgress + inReview;

  const recentActivity = await getRecentActivity(projects);

  const allTaskGroupsByProject = new Map(
    allTaskGroups.map((group) => [group.projectId, group.total]),
  );
  const completedTaskGroupsByProject = new Map(
    completedTaskGroups.map((group) => [group.projectId, group.total]),
  );
  const totalProjectTasks = allTaskGroups.reduce((total, group) => total + group.total, 0);
  const totalProjectCompleted = completedTaskGroups.reduce((total, group) => total + group.total, 0);
  const overviewProjects = [...projects]
    .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))
    .slice(0, RECENT_ITEMS_LIMIT)
    .map((project) => {
    const totalTasks = allTaskGroupsByProject.get(project.id) ?? 0;
    const completedTasks = completedTaskGroupsByProject.get(project.id) ?? 0;
    return {
      id: project.id,
      name: project.name,
      status: project.status,
      ownerId: project.ownerId,
      totalTasks,
      completedTasks,
      completionPercentage: totalTasks === 0 ? 0 : Math.round((completedTasks / totalTasks) * 100),
    };
    });
  const projectCount = projects.length;
  const activeProjectCount = projects.filter((project) => project.status === "Active").length;

  return {
    stats: {
      activeProjects,
      openTasks,
      completedTasks: completed,
      overdueTasks: overdue,
    },
    taskStatusCounts,
    personalStats: {
      myTasks,
      overdue: myOverdue,
      dueToday: myDueToday,
      completedThisMonth,
    },
    myTaskStatusCounts: {
      todo: myTodo,
      inProgress: myInProgress,
      inReview: myInReview,
      completed: myCompleted,
      total: myTodo + myInProgress + myInReview + myCompleted,
    },
    priorityTasks,
    projectOverview: {
      projectCount,
      activeProjectCount,
      totalTasks: totalProjectTasks,
      completedTasks: totalProjectCompleted,
      completionPercentage: totalProjectTasks === 0
        ? 0
        : Math.round((totalProjectCompleted / totalProjectTasks) * 100),
      projects: overviewProjects,
    },
    recentActivity,
  };
};

const getCompletedThisMonthCount = async (
  userId: number,
  activeProjectIds: number[],
  monthStart: Temporal.Instant,
  nextMonthStart: Temporal.Instant,
) => {
  if (activeProjectIds.length === 0) return 0;

  const completionEvents = await db.orm.public.TaskActivity
    .where({ action: "STATUS_CHANGED", field: "status", newValue: "COMPLETED" })
    .where((activity) =>
      and(
        activity.createdAt.gte(monthStart.toString()),
        activity.createdAt.lt(nextMonthStart.toString()),
      ),
    )
    .groupBy("taskId")
    .aggregate((aggregate) => ({ events: aggregate.count() }));
  const completedTaskIds = completionEvents.map((event) => event.taskId);
  if (completedTaskIds.length === 0) return 0;

  const result = await db.orm.public.Task
    .where((task) => task.id.in(completedTaskIds))
    .where((task) => task.projectId.in(activeProjectIds))
    .where({
      assigneeId: userId,
      status: TASK_STATUS.COMPLETED,
      deletedAt: null,
    })
    .aggregate((aggregate) => ({ total: aggregate.count() }));

  return result.total;
};

const getPriorityTasks = async (
  tasks: typeof db.orm.public.Task | null,
  projects: { id: number; name: string; ownerId: number; status: string }[],
  dateWindow: ReturnType<typeof getDashboardDateWindow>,
) => {
  if (!tasks) return [];

  const incomplete = tasks.where((task) =>
    or(
      task.status.eq(TASK_STATUS.TODO),
      task.status.eq(TASK_STATUS.IN_PROGRESS),
      task.status.eq(TASK_STATUS.IN_REVIEW),
    ),
  );
  const startOfNextWeek = dateWindow.dueTomorrowStart;
  const [overdueTasks, dueTodayTasks, dueSoonTasks, otherCandidates] =
    await Promise.all([
      incomplete
        .select("id", "title", "status", "priority", "dueDate", "updatedAt", "projectId", "assigneeId")
        .where((task) => task.dueDate.lt(dateWindow.dueTodayStart))
        .orderBy((task) => task.dueDate.asc())
        .limit(PRIORITY_TASK_LIMIT)
        .all(),
      incomplete
        .select("id", "title", "status", "priority", "dueDate", "updatedAt", "projectId", "assigneeId")
        .where((task) =>
          and(
            task.dueDate.gte(dateWindow.dueTodayStart),
            task.dueDate.lt(dateWindow.dueTomorrowStart),
          ),
        )
        .orderBy((task) => task.priority.desc())
        .limit(PRIORITY_TASK_LIMIT)
        .all(),
      incomplete
        .select("id", "title", "status", "priority", "dueDate", "updatedAt", "projectId", "assigneeId")
        .where((task) =>
          and(
            task.dueDate.gte(startOfNextWeek),
            task.dueDate.lt(dateWindow.dueNextWeekStart),
          ),
        )
        .orderBy((task) => task.dueDate.asc())
        .limit(PRIORITY_TASK_LIMIT)
        .all(),
      incomplete
        .select("id", "title", "status", "priority", "dueDate", "updatedAt", "projectId", "assigneeId")
        .orderBy((task) => task.priority.desc())
        .orderBy((task) => task.updatedAt.desc())
        .limit(PRIORITY_TASK_LIMIT * 4)
        .all(),
    ]);

  const uniqueTasks = new Map<number, (typeof overdueTasks)[number]>();
  for (const task of [...overdueTasks, ...dueTodayTasks, ...dueSoonTasks, ...otherCandidates]) {
    uniqueTasks.set(task.id, task);
  }

  const today = dateWindow.today;
  const nextWeek = today.add({ days: 7 });
  const taskDate = (task: (typeof overdueTasks)[number]) =>
    task.dueDate === null
      ? null
      : Temporal.Instant.from(String(task.dueDate))
          .toZonedDateTimeISO("UTC")
          .toPlainDate();
  const category = (task: (typeof overdueTasks)[number]) => {
    const dueDate = taskDate(task);
    if (!dueDate) return 3;
    const comparedToToday = Temporal.PlainDate.compare(dueDate, today);
    if (comparedToToday < 0) return 0;
    if (comparedToToday === 0) return 1;
    if (Temporal.PlainDate.compare(dueDate, nextWeek) <= 0) return 2;
    return 3;
  };

  const selectedTasks = [...uniqueTasks.values()]
    .sort((left, right) => {
      const leftCategory = category(left);
      const rightCategory = category(right);
      if (leftCategory !== rightCategory) return leftCategory - rightCategory;
      const leftDate = taskDate(left);
      const rightDate = taskDate(right);
      if (leftCategory < 3 && leftDate && rightDate) {
        const comparison = Temporal.PlainDate.compare(leftDate, rightDate);
        if (comparison !== 0) return comparison;
      }
      if (left.priority !== right.priority) return right.priority - left.priority;
      if (leftDate && rightDate) {
        const comparison = Temporal.PlainDate.compare(leftDate, rightDate);
        if (comparison !== 0) return comparison;
      } else if (leftDate) {
        return -1;
      } else if (rightDate) {
        return 1;
      }
      return String(right.updatedAt).localeCompare(String(left.updatedAt)) || right.id - left.id;
    })
    .slice(0, PRIORITY_TASK_LIMIT);

  if (selectedTasks.length === 0) return [];

  const projectMap = new Map(projects.map((project) => [project.id, project]));
  const assignee = await db.orm.public.User.select("id", "name", "email", "status")
    .where((user) => user.id.eq(selectedTasks[0]!.assigneeId!))
    .first();
  const assigneeSummary = assignee && assignee.status !== "DELETED"
    ? { id: assignee.id, name: assignee.name, email: assignee.email }
    : null;

  return selectedTasks.flatMap((task) => {
    const project = projectMap.get(task.projectId);
    if (!project) return [];
    return [{
      id: task.id,
      title: task.title,
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate,
      updatedAt: task.updatedAt,
      project: { id: project.id, name: project.name },
      assignee: assigneeSummary,
    }];
  });
};

const getRecentActivity = async (
  projects: {
    id: number;
    name: string;
    ownerId: number;
    status: string;
  }[],
) => {
  if (projects.length === 0) return [];

  const projectIds = projects.map((project) => project.id);
  const tasks = await db.orm.public.Task.select("id", "title", "projectId")
    .where((task) => task.projectId.in(projectIds))
    .where({ deletedAt: null })
    .all();
  const taskIds = tasks.map((task) => task.id);

  const [projectActivities, taskActivities] = await Promise.all([
    db.orm.public.ProjectActivity.where((activity) =>
      activity.projectId.in(projectIds),
    )
      .orderBy((activity) => activity.createdAt.desc())
      .limit(RECENT_ACTIVITY_LIMIT)
      .all(),
    taskIds.length
      ? db.orm.public.TaskActivity.where((activity) =>
          activity.taskId.in(taskIds),
        )
          .orderBy((activity) => activity.createdAt.desc())
          .limit(RECENT_ACTIVITY_LIMIT)
          .all()
      : Promise.resolve([]),
  ]);

  const projectMap = new Map(projects.map((project) => [project.id, project]));
  const taskMap = new Map(tasks.map((task) => [task.id, task]));
  const actorIds = [
    ...new Set(
      [...projectActivities, ...taskActivities].flatMap((activity) =>
        activity.actorId === null ? [] : [activity.actorId],
      ),
    ),
  ];
  const actors = actorIds.length
    ? await db.orm.public.User.select("id", "name", "status")
        .where((user) => user.id.in(actorIds))
        .all()
    : [];
  const actorMap = new Map(
    actors
      .filter((actor) => actor.status !== "DELETED")
      .map(({ id, name }) => [id, { id, name }]),
  );

  const projectEvents = projectActivities.map((activity) => {
    const project = projectMap.get(activity.projectId)!;
    return {
      id: `project-${activity.id}`,
      action: activity.action,
      field: activity.field,
      oldValue: activity.oldValue,
      newValue: activity.newValue,
      description: activity.description,
      createdAt: activity.createdAt,
      actor:
        activity.actorId === null
          ? null
          : (actorMap.get(activity.actorId) ?? null),
      project: { id: project.id, name: project.name, ownerId: project.ownerId },
      task: null,
    };
  });
  const taskEvents = taskActivities.flatMap((activity) => {
    const task = taskMap.get(activity.taskId);
    if (!task) return [];
    const project = projectMap.get(task.projectId);
    if (!project) return [];
    return [{
      id: `task-${activity.id}`,
      action: activity.action,
      field: activity.field,
      oldValue: activity.oldValue,
      newValue: activity.newValue,
      description: activity.description,
      createdAt: activity.createdAt,
      actor:
        activity.actorId === null
          ? null
          : (actorMap.get(activity.actorId) ?? null),
      project: { id: project.id, name: project.name, ownerId: project.ownerId },
      task: { id: task.id, title: task.title },
    }];
  });

  return [...projectEvents, ...taskEvents]
    .sort((a, b) =>
      Temporal.Instant.compare(
        Temporal.Instant.from(String(b.createdAt)),
        Temporal.Instant.from(String(a.createdAt)),
      ),
    )
    .slice(0, RECENT_ACTIVITY_LIMIT);
};
