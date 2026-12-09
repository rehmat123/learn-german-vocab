import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Applied in the test workers before any test file imports db.ts, so PrismaClient uses test.db.
    // Prisma does not override variables that are already set, so server/.env cannot redirect to dev.db.
    env: {
      DATABASE_URL: "file:./test.db",
      UNSPLASH_ACCESS_KEY: "",
      NODE_ENV: "test",
      SMTP_HOST: "",
      MAIL_FROM: "",
      APP_URL: "http://localhost:5173",
    },
    globalSetup: ["./test/globalSetup.ts"],
    setupFiles: ["./test/setup.ts"],
    // One SQLite file shared by all tests: run files one after another.
    fileParallelism: false,
    include: ["src/**/*.test.ts"],
  },
});
