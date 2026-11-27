import { describe, expect, it } from "vitest";
import { resolvePrismaDatabaseConnection } from "../src/config/prisma-cli-config.js";

describe("Prisma CLI environment configuration", () => {
  it.each([undefined, "prodution", "staging"]) (
    "rejects invalid NODE_ENV value %s",
    (NODE_ENV) => {
      expect(() => resolvePrismaDatabaseConnection({ NODE_ENV })).toThrow(
        'NODE_ENV must be set to "development", "test", or "production"',
      );
    },
  );

  it("requires DATABASE_URL_UNPOOLED in production without falling back", () => {
    expect(() =>
      resolvePrismaDatabaseConnection({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://pooled.example/taskflow",
      }),
    ).toThrow(
      "DATABASE_URL_UNPOOLED is required for production Prisma migration commands",
    );
  });

  it("uses DATABASE_URL_UNPOOLED for production migrations", () => {
    expect(
      resolvePrismaDatabaseConnection({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://pooled.example/taskflow",
        DATABASE_URL_UNPOOLED: "postgresql://direct.example/taskflow",
      }),
    ).toBe("postgresql://direct.example/taskflow");
  });

  it.each(["development", "test"] as const)(
    "preserves connection precedence in %s mode",
    (NODE_ENV) => {
      expect(
        resolvePrismaDatabaseConnection({
          NODE_ENV,
          DATABASE_URL: "postgresql://runtime.example/taskflow",
          DATABASE_URL_UNPOOLED: "postgresql://direct.example/taskflow",
        }),
      ).toBe("postgresql://direct.example/taskflow");

      expect(
        resolvePrismaDatabaseConnection({
          NODE_ENV,
          DATABASE_URL: "postgresql://runtime.example/taskflow",
        }),
      ).toBe("postgresql://runtime.example/taskflow");
    },
  );
});
