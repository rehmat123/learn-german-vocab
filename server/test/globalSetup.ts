import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { GlobalSetupContext } from "vitest/node";

const TEST_DATABASE_URL = "file:./test.db";
const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Recreates server/prisma/test.db from the migrations once per run. Refuses any other database,
 * so a misconfigured run can never wipe dev.db.
 */
export default function setup({ config }: GlobalSetupContext) {
  const url = config.env?.DATABASE_URL;
  if (url !== TEST_DATABASE_URL) {
    throw new Error(`Refusing to reset ${url ?? "(unset)"}: tests only run against ${TEST_DATABASE_URL}`);
  }
  execSync("npx prisma migrate reset --force --skip-seed --skip-generate", {
    cwd: serverDir,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: "inherit",
  });
}
