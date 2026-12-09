import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient, type Client } from "@libsql/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPrismaClient } from "../db.js";
import { copyLocal, migrate, migrationFolders } from "./turso.js";

// Local libSQL files stand in for Turso: same client and SQL dialect, no network.
let dir: string;
const clients: Client[] = [];
const open = (name: string) => {
  const c = createClient({ url: `file:${path.join(dir, name)}` });
  clients.push(c);
  return c;
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "turso-test-"));
});

afterEach(() => {
  for (const c of clients.splice(0)) c.close();
  // Windows can keep a just-closed SQLite file locked for a moment; leftovers in the temp dir are harmless.
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    /* ignore */
  }
});

const count = async (db: Client, table: string) =>
  Number((await db.execute(`SELECT COUNT(*) AS n FROM "${table}"`)).rows[0].n);

async function insertUserWithWord(db: Client, id: number, username: string) {
  await db.execute({
    sql: `INSERT INTO "User" (id, username, passwordHash, email, newWordsPerDay, createdAt) VALUES (?, ?, 'hash', ?, 5, ?)`,
    args: [id, username, `${username}@example.com`, Date.now()],
  });
  await insertWord(db, id, "Haus", `haus-${id}`);
}

async function insertWord(db: Client, userId: number, german: string, key: string) {
  await db.execute({
    sql: `INSERT INTO "Word" (userId, german, english, partOfSpeech, level, topic, sentenceDe, sentenceEn, imageQuery,
            source, createdAt, key)
          VALUES (?, ?, 'x', 'noun', 'B1', 'Alltag', 'Satz.', 'Sentence.', 'x', 'custom', ?, ?)`,
    args: [userId, german, Date.now(), key],
  });
}

describe("migrate", () => {
  it("applies every migration once, records it like Prisma does, and is a no-op the second time", async () => {
    const db = open("target.db");
    const all = migrationFolders();
    expect(all.length).toBeGreaterThan(0);

    expect(await migrate(db)).toEqual(all);
    const rows = await db.execute(`SELECT migration_name, checksum, finished_at FROM "_prisma_migrations"`);
    expect(rows.rows.map((r) => r.migration_name)).toEqual(all);
    expect(rows.rows.every((r) => String(r.checksum).length === 64 && r.finished_at)).toBe(true);

    expect(await migrate(db)).toEqual([]);
    expect(await count(db, "_prisma_migrations")).toBe(all.length);
  });

  it("creates the schema the app expects (the unclaimed legacy user exists)", async () => {
    const db = open("target.db");
    await migrate(db);
    const legacy = await db.execute(`SELECT id, passwordHash FROM "User"`);
    expect(legacy.rows).toEqual([expect.objectContaining({ id: 1, passwordHash: "" })]);
  });
});

describe("copyLocal", () => {
  it("copies users, words and progress, but not sessions or reset tokens", async () => {
    const src = open("local.db");
    await migrate(src);
    await src.execute(`UPDATE "User" SET passwordHash = 'hash', username = 'me', email = 'me@example.com' WHERE id = 1`);
    await insertWord(src, 1, "Baum", "baum");
    await insertUserWithWord(src, 2, "anna");
    await src.execute({
      sql: `INSERT INTO "Session" (id, userId, expiresAt, createdAt) VALUES ('h', 2, ?, ?)`,
      args: [Date.now() + 1e9, Date.now()],
    });

    const dst = open("target.db");
    await migrate(dst);
    const counts = await copyLocal(src, dst);

    expect(counts.User).toBe(2);
    expect(counts.Word).toBe(2);
    expect(counts).not.toHaveProperty("Session");
    expect(await count(dst, "Session")).toBe(0);
    const me = await dst.execute(`SELECT username, passwordHash, email FROM "User" WHERE id = 1`);
    expect(me.rows[0]).toEqual(expect.objectContaining({ username: "me", passwordHash: "hash", email: "me@example.com" }));
    const words = await dst.execute(`SELECT userId, german FROM "Word" ORDER BY userId`);
    expect(words.rows.map((r) => [r.userId, r.german])).toEqual([
      [1, "Baum"],
      [2, "Haus"],
    ]);
  });

  it("refuses to copy into a database that already has accounts or words", async () => {
    const src = open("local.db");
    await migrate(src);
    const dst = open("target.db");
    await migrate(dst);
    await insertUserWithWord(dst, 2, "live");

    await expect(copyLocal(src, dst)).rejects.toThrow("refusing to copy");
    expect(await count(dst, "Word")).toBe(1);
  });
});

describe("live database protection", () => {
  it("the test run never sees a Turso URL, whatever server/.env contains", () => {
    expect(process.env.TURSO_DATABASE_URL ?? "").toBe("");
  });

  it("createPrismaClient refuses a hosted Turso database while NODE_ENV=test", () => {
    expect(() =>
      createPrismaClient({ TURSO_DATABASE_URL: "libsql://live.example.turso.io", NODE_ENV: "test" } as NodeJS.ProcessEnv),
    ).toThrow("Refusing to use a hosted Turso database");
  });
});

describe("createPrismaClient with TURSO_DATABASE_URL", () => {
  it("talks to the libSQL database through the driver adapter", async () => {
    const file = path.join(dir, "prisma.db");
    await migrate(open("prisma.db"));
    const prisma = createPrismaClient({ TURSO_DATABASE_URL: `file:${file}` } as NodeJS.ProcessEnv);
    try {
      const user = await prisma.user.update({ where: { id: 1 }, data: { username: "via-adapter" } });
      expect(user.username).toBe("via-adapter");
      // Interactive transactions are what the auth routes rely on.
      const n = await prisma.$transaction(async (tx) => tx.user.count());
      expect(n).toBe(1);
    } finally {
      await prisma.$disconnect();
    }
  });
});
