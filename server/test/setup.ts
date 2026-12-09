import { afterAll, beforeAll, beforeEach } from "vitest";
import { prisma } from "../src/db.js";
import { setMailer } from "../src/lib/mailer.js";
import { fakeMailer, resetDb } from "./helpers.js";

function assertTestDatabase() {
  if (!process.env.DATABASE_URL?.endsWith("test.db")) {
    throw new Error(`Tests must run against test.db, not ${process.env.DATABASE_URL ?? "(unset)"}`);
  }
  if (process.env.TURSO_DATABASE_URL?.trim()) {
    throw new Error("Tests must not run with TURSO_DATABASE_URL set (that is the live database)");
  }
}

// Checked at import as well, before any hook can write to the database.
assertTestDatabase();

beforeAll(() => {
  assertTestDatabase();
  // No test ever sends real mail.
  setMailer(fakeMailer);
});

beforeEach(resetDb);

afterAll(() => prisma.$disconnect());
