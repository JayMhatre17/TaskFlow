import "dotenv/config";
import { createServer } from "node:http";
import { apiRuntimeConfig } from "./config/api-runtime-config.js";
import { db } from "./prisma/db.js";
import app from "./app.js";

const PORT = apiRuntimeConfig.port;
const SHUTDOWN_TIMEOUT_MS = 30_000;
const server = createServer(app);
let isListening = false;
let shutdownPromise: Promise<void> | undefined;
let databaseClosePromise: Promise<void> | undefined;

const closeDatabase = () => {
  databaseClosePromise ??= (async () => {
    try {
      await db.close();
      console.info("Database client closed");
    } catch {
      process.exitCode = 1;
      console.error("Database client failed to close cleanly");
    }
  })();
  return databaseClosePromise;
};

const shutdown = (signal: NodeJS.Signals) => {
  if (shutdownPromise) {
    console.info(`Shutdown already in progress; ignoring ${signal}`);
    return shutdownPromise;
  }

  console.info(`Received ${signal}; stopping HTTP server`);
  shutdownPromise = new Promise((resolve) => {
    const timeout = setTimeout(() => {
      console.error("Graceful shutdown timed out; closing active connections");
      server.closeAllConnections();
    }, SHUTDOWN_TIMEOUT_MS);

    server.close((error) => {
      clearTimeout(timeout);
      if (error) {
        process.exitCode = 1;
        console.error("HTTP server failed to close cleanly");
      } else {
        console.info("HTTP server closed");
      }

      void closeDatabase().finally(resolve);
    });
  });

  return shutdownPromise;
};

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

server.on("error", (error: NodeJS.ErrnoException) => {
  if (!isListening) {
    process.exitCode = 1;
    console.error(`API server failed to start: ${error.code ?? "unknown error"}`);
    void closeDatabase();
    return;
  }

  console.error(`HTTP server error: ${error.code ?? "unknown error"}`);
});

server.listen(PORT, () => {
  isListening = true;
  console.info(`Server running on port http://localhost:${PORT}`);
});
