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
      BREVO_API_KEY: "",
      // Never the paid Claude API: tests inject a fake client with setAiClient().
      ANTHROPIC_API_KEY: "",
      // Never the live database: set (empty) here, so dotenv cannot fill them in from server/.env, because
      // dotenv does not override variables that already exist. db.ts also refuses Turso when NODE_ENV=test.
      TURSO_DATABASE_URL: "",
      TURSO_AUTH_TOKEN: "",
      APP_URL: "http://localhost:5173",
    },
    globalSetup: ["./test/globalSetup.ts"],
    setupFiles: ["./test/setup.ts"],
    // One SQLite file shared by all tests: run files one after another.
    fileParallelism: false,
    include: ["src/**/*.test.ts"],
  },
});
