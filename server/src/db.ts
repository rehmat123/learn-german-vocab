import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";

/**
 * Production (e.g. Render) uses a hosted Turso/libSQL database when TURSO_DATABASE_URL is set, because free
 * hosts wipe local files on every deploy. Locally and in tests the SQLite file from DATABASE_URL is used.
 */
export function createPrismaClient(env: NodeJS.ProcessEnv = process.env): PrismaClient {
  const url = env.TURSO_DATABASE_URL?.trim();
  // Tests wipe their database before every test: they must never reach a hosted (live) database.
  if (url && env.NODE_ENV === "test" && !url.startsWith("file:")) {
    throw new Error("Refusing to use a hosted Turso database while NODE_ENV=test");
  }
  if (url) {
    return new PrismaClient({ adapter: new PrismaLibSQL({ url, authToken: env.TURSO_AUTH_TOKEN?.trim() }) });
  }
  return new PrismaClient();
}

export const prisma = createPrismaClient();

/** The user row; requireAuth guarantees it exists (sessions cascade-delete with their user). */
export async function getUser(userId: number) {
  return prisma.user.findUniqueOrThrow({ where: { id: userId } });
}
