"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "../ui/Popover";
import { Bell, Check } from "lucide-react";
import { Button } from "../ui/button";
import {
  useMarkAllNotificationsAsRead,
  useMarkNotificationAsRead,
  useNotifications,
  useUnreadNotificationCount,
} from "@/hooks/queries/useNotifications";

const formatRelativeTime = (timestamp: string) => {
  const date = new Date(timestamp);
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  if (!Number.isFinite(seconds)) return "";
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const units: Array<[number, Intl.RelativeTimeFormatUnit]> = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
    [4.345, "week"],
    [12, "month"],
    [Number.POSITIVE_INFINITY, "year"],
  ];
  let value = seconds;
  for (const [limit, unit] of units) {
    if (Math.abs(value) < limit) return formatter.format(Math.round(value), unit);
    value /= limit;
  }
  return formatter.format(Math.round(value), "year");
};

const NotificationPopover = () => {
  const [open, setOpen] = useState(false);
  const notificationsQuery = useNotifications(open);
  const unreadCountQuery = useUnreadNotificationCount();
  const markRead = useMarkNotificationAsRead();
  const markAllRead = useMarkAllNotificationsAsRead();
  const unreadCount = unreadCountQuery.data?.notification ?? 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative cursor-pointer"
            aria-label={
              unreadCount > 0
                ? `Notifications, ${unreadCount} unread`
                : "Notifications"
            }
          />
        }
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-[min(24rem,calc(100vw-2rem))]">
        <PopoverHeader>
          <div className="flex items-center justify-between gap-2">
            <PopoverTitle>Notifications</PopoverTitle>
            {unreadCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-auto px-2 py-1 text-xs"
                disabled={markAllRead.isPending}
                onClick={() => markAllRead.mutate()}
              >
                Mark all as read
              </Button>
            )}
          </div>
        </PopoverHeader>
        {markRead.isError || markAllRead.isError ? (
          <p role="alert" className="text-sm text-destructive">
            Unable to update notifications. Please try again.
          </p>
        ) : null}
        {unreadCountQuery.isError || notificationsQuery.isError ? (
          <p role="alert" className="py-4 text-center text-sm text-destructive">
            Unable to load notifications. Please try again.
          </p>
        ) : notificationsQuery.isLoading ? (
          <p className="py-6 text-center text-sm text-muted-foreground" role="status">
            Loading notifications…
          </p>
        ) : notificationsQuery.data?.notifications.length ? (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {notificationsQuery.data.notifications.map((notification) => (
              <li
                key={notification.id}
                className={`flex items-start gap-2 rounded-md px-2 py-3 ${notification.isRead ? "" : "bg-primary/10"}`}
              >
                <div className="min-w-0 flex-1">
                  {notification.taskId ? (
                    <Link
                      href={`/tasks/${notification.taskId}`}
                      className="block rounded-sm text-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => {
                        if (!notification.isRead) markRead.mutate(notification.id);
                      }}
                    >
                      <p className="break-words text-sm font-medium">{notification.title}</p>
                      <p className="mt-1 break-words text-sm text-muted-foreground">{notification.message}</p>
                    </Link>
                  ) : (
                    <>
                      <p className="break-words text-sm font-medium">{notification.title}</p>
                      <p className="mt-1 break-words text-sm text-muted-foreground">{notification.message}</p>
                    </>
                  )}
                  <time dateTime={notification.createdAt} className="mt-1 block text-xs text-muted-foreground">
                    {formatRelativeTime(notification.createdAt)}
                  </time>
                </div>
                {!notification.isRead && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Mark ${notification.title} as read`}
                    title="Mark as read"
                    disabled={markRead.isPending}
                    onClick={() => markRead.mutate(notification.id)}
                  >
                    <Check size={16} />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No notifications
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
};

export default NotificationPopover;
