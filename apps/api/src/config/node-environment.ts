export type NodeEnvironment = "development" | "test" | "production";

const allowedNodeEnvironments: readonly NodeEnvironment[] = [
  "development",
  "test",
  "production",
];

export const validateNodeEnvironment = (
  value: string | undefined,
): NodeEnvironment => {
  if (!allowedNodeEnvironments.includes(value as NodeEnvironment)) {
    throw new Error(
      'NODE_ENV must be set to "development", "test", or "production"',
    );
  }

  return value as NodeEnvironment;
};
