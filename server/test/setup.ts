import { afterAll, beforeAll, beforeEach } from "vitest";
import { prisma } from "../src/db.js";
import { setMailer } from "../src/lib/mailer.js";
import { fakeMailer, resetDb } from "./helpers.js";

function assertTestDatabase() {
  if (!process.env.DATABASE_URL?.endsWith("test.db")) {
    throw new Error(`Tests must run against test.db, not ${process.env.DATABASE_URL ?? "(unset)"}`);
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
