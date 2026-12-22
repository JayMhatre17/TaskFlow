import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  output: process.env.VERCEL ? undefined : "standalone",
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  async rewrites() {
    const isDevelopment = process.env.NODE_ENV === "development";
    const apiOrigin =
      process.env.TASKFLOW_API_ORIGIN ??
      (isDevelopment ? process.env.NEXT_PUBLIC_API_URL : undefined);

    if (!apiOrigin) {
      throw new Error(
        isDevelopment
          ? "TASKFLOW_API_ORIGIN or NEXT_PUBLIC_API_URL must be configured for development"
          : "TASKFLOW_API_ORIGIN must be configured for production",
      );
    }

    let parsedOrigin: URL;

    try {
      parsedOrigin = new URL(apiOrigin);
    } catch {
      throw new Error("The configured API origin must be a valid HTTP(S) origin");
    }

    if (
      !["http:", "https:"].includes(parsedOrigin.protocol) ||
      parsedOrigin.pathname !== "/" ||
      parsedOrigin.search ||
      parsedOrigin.hash ||
      parsedOrigin.username ||
      parsedOrigin.password
    ) {
      throw new Error("The configured API origin must be a valid HTTP(S) origin");
    }

    return [
      {
        source: "/api/:path*",
        destination: `${parsedOrigin.origin}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
