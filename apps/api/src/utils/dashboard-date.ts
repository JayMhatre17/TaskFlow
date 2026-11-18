import { Temporal } from "@js-temporal/polyfill";

export const TASKFLOW_DATE_TIME_ZONE = "Asia/Kolkata";

export const getDashboardDateWindow = () => {
  const today = Temporal.Now.plainDateISO(TASKFLOW_DATE_TIME_ZONE);
  const tomorrow = today.add({ days: 1 });
  const nextWeekStart = today.add({ days: 8 });
  const monthStart = today.with({ day: 1 });
  const nextMonthStart = monthStart.add({ months: 1 });

  // Task due dates are stored as UTC midnight values representing a calendar date.
  const dueTodayStart = Temporal.Instant.from(`${today.toString()}T00:00:00Z`);
  const dueTomorrowStart = Temporal.Instant.from(`${tomorrow.toString()}T00:00:00Z`);
  const dueNextWeekStart = Temporal.Instant.from(`${nextWeekStart.toString()}T00:00:00Z`);
  const monthStartInstant = monthStart
    .toZonedDateTime({
      timeZone: TASKFLOW_DATE_TIME_ZONE,
      plainTime: Temporal.PlainTime.from("00:00"),
    })
    .toInstant();
  const nextMonthStartInstant = nextMonthStart
    .toZonedDateTime({
      timeZone: TASKFLOW_DATE_TIME_ZONE,
      plainTime: Temporal.PlainTime.from("00:00"),
    })
    .toInstant();

  return {
    today,
    dueTodayStart,
    dueTomorrowStart,
    dueNextWeekStart,
    monthStartInstant,
    nextMonthStartInstant,
  };
};
