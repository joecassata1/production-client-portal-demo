import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Vitest runs in Node. Tests that touch the database get a real, throwaway
 * D1 and KV from wrangler's getPlatformProxy (test/db.ts), so queries run
 * on the same SQLite engine and Prisma D1 adapter as production.
 */
const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\//, replacement: `${root}/` },
      // "server-only" throws outside React's server build; tests are server code.
      { find: "server-only", replacement: `${root}/test/stubs/server-only.ts` },
    ],
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts", "services/**/*.test.ts"],
    setupFiles: ["test/setup.ts"],
    hookTimeout: 30_000,
    testTimeout: 15_000,
  },
});
