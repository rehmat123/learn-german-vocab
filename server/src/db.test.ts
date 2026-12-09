import { describe, expect, it } from "vitest";
import { prisma } from "./db.js";
import { LEGACY_USER_ID } from "../test/helpers.js";

describe("test infrastructure", () => {
  it("runs against test.db", () => {
    expect(process.env.DATABASE_URL).toBe("file:./test.db");
  });

  it("starts every test with only the unclaimed legacy user and empty tables", async () => {
    const users = await prisma.user.findMany();
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ id: LEGACY_USER_ID, username: "learner", passwordHash: "", email: null });
    expect(await prisma.word.count()).toBe(0);
    expect(await prisma.session.count()).toBe(0);
    expect(await prisma.passwordResetToken.count()).toBe(0);
  });

  it("restarts the id counter, so the next created user gets id 2", async () => {
    const user = await prisma.user.create({ data: { username: "someone", passwordHash: "x" } });
    expect(user.id).toBe(2);
  });

  it("still restarts the id counter after a previous test created users", async () => {
    const user = await prisma.user.create({ data: { username: "someone-else", passwordHash: "x" } });
    expect(user.id).toBe(2);
  });
});
