import "dotenv/config";
import { definePrismaConfig } from "prisma/config";
import { defineConfig as ormConfig } from "@prisma/orm-postgres/config";
import { resolvePrismaDatabaseConnection } from "./src/config/prisma-cli-config.js";

const connection = resolvePrismaDatabaseConnection(process.env);

export default definePrismaConfig({
  orm: ormConfig({
    contract: "./src/prisma/contract.prisma",
    db: {
      connection: connection!,
    },
  }),
});
