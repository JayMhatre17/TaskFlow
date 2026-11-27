import { validateNodeEnvironment } from "./node-environment.js";

type PrismaEnvironment = Pick<
  NodeJS.ProcessEnv,
  "NODE_ENV" | "DATABASE_URL" | "DATABASE_URL_UNPOOLED"
>;

export const resolvePrismaDatabaseConnection = (env: PrismaEnvironment) => {
  const nodeEnvironment = validateNodeEnvironment(env.NODE_ENV);

  if (nodeEnvironment === "production") {
    const unpooledConnection = env.DATABASE_URL_UNPOOLED;
    if (!unpooledConnection?.trim()) {
      throw new Error(
        "DATABASE_URL_UNPOOLED is required for production Prisma migration commands",
      );
    }
    return unpooledConnection;
  }

  return env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL;
};
