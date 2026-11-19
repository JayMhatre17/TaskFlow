const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const getSessionCookieSecurityOptions = (
  nodeEnv = process.env.NODE_ENV,
) => ({
  httpOnly: true,
  secure: nodeEnv === "production",
  sameSite: "lax" as const,
  path: "/",
});

export const getSessionCookieOptions = (nodeEnv = process.env.NODE_ENV) => ({
  ...getSessionCookieSecurityOptions(nodeEnv),
  maxAge: SESSION_MAX_AGE_MS,
});
