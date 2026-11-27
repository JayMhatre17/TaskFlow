import { randomBytes } from "node:crypto";
import { db } from "../prisma/db.js";
import { Temporal } from "@js-temporal/polyfill";

const SESSION_DURATION_SECONDS = 7 * 24 * 60 * 60; // 7 days in seconds

export const buildSessionRecord = (userId: number) => ({
  id: randomBytes(32).toString("hex"),
  userId,
  expiresAt: Temporal.Now.instant().add({
    seconds: SESSION_DURATION_SECONDS,
  }),
});

export const createSession = async (userId: number) =>
  db.orm.public.Session.create(buildSessionRecord(userId));

export const getSessionById = async (sessionId: string) => {
  return db.orm.public.Session.where({ id: sessionId }).first();
};

export const isSessionExpired = (expiresAt: Temporal.Instant) => {
  return expiresAt.epochMilliseconds <= Date.now();
};

export const deleteSession = async (sessionId: string) => {
  const session = await db.orm.public.Session.where({ id: sessionId });

  if (!session) {
    return null;
  }
  return session.delete();
};
