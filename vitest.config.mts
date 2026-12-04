import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: { APP_SECRET: "test-secret-test-secret-test-secret-0123456789", DATABASE_URL: "", PGLITE_DIR: "memory" },
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
