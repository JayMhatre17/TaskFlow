import "dotenv/config";
import { definePrismaConfig } from "prisma/config";
import { defineConfig as ormConfig } from "@prisma/orm-postgres/config";

const isProduction = process.env.NODE_ENV === "production";
const unpooledConnection = process.env["DATABASE_URL_UNPOOLED"];

if (isProduction && !unpooledConnection) {
  throw new Error(
    "DATABASE_URL_UNPOOLED is required for production Prisma migration commands",
  );
}

export default definePrismaConfig({
  orm: ormConfig({
    contract: "./src/prisma/contract.prisma",
    db: {
      connection:
        unpooledConnection ?? process.env["DATABASE_URL"]!,
    },
  }),
});
