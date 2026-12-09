/**
 * Turso (hosted libSQL) helpers. `prisma migrate deploy` cannot talk to Turso, so this applies the same
 * migration files and records them in Prisma's own `_prisma_migrations` table.
 *
 *   node dist/scripts/turso.js migrate                 apply pending migrations (run on every start)
 *   node dist/scripts/turso.js copy-local <file.db>    one-off: copy a local SQLite database's data to Turso
 *
 * Needs TURSO_DATABASE_URL (libsql://...) and TURSO_AUTH_TOKEN. Without TURSO_DATABASE_URL `migrate` does nothing,
 * so the same start command works locally (where `prisma migrate` manages the SQLite file).
 */
import "dotenv/config";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type Client, type InStatement } from "@libsql/client";

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../prisma/migrations");

/** Tables that are not copied: Prisma's bookkeeping, SQLite internals, and short-lived login data. */
const SKIP_TABLES = new Set(["_prisma_migrations", "sqlite_sequence", "Session", "PasswordResetToken"]);

function tursoClient(): Client | null {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  if (!url) return null;
  return createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN?.trim() });
}

export function migrationFolders(dir = MIGRATIONS_DIR): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, "migration.sql")))
    .map((d) => d.name)
    .sort();
}

export async function migrate(db: Client, dir = MIGRATIONS_DIR): Promise<string[]> {
  await db.execute(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "checksum" TEXT NOT NULL,
    "finished_at" DATETIME,
    "migration_name" TEXT NOT NULL,
    "logs" TEXT,
    "rolled_back_at" DATETIME,
    "started_at" DATETIME NOT NULL DEFAULT current_timestamp,
    "applied_steps_count" INTEGER UNSIGNED NOT NULL DEFAULT 0
  )`);
  const done = await db.execute(
    `SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
  );
  const applied = new Set(done.rows.map((r) => String(r.migration_name)));

  const newlyApplied: string[] = [];
  for (const name of migrationFolders(dir)) {
    if (applied.has(name)) continue;
    const sql = fs.readFileSync(path.join(dir, name, "migration.sql"), "utf8");
    const startedAt = new Date().toISOString();
    await db.executeMultiple(sql);
    await db.execute({
      sql: `INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, started_at, applied_steps_count)
            VALUES (?, ?, ?, ?, ?, 1)`,
      args: [randomUUID(), createHash("sha256").update(sql).digest("hex"), new Date().toISOString(), name, startedAt],
    });
    newlyApplied.push(name);
  }
  return newlyApplied;
}

/** Orders tables so that every table comes after the tables its foreign keys point to. */
async function tablesInDependencyOrder(src: Client): Promise<string[]> {
  const res = await src.execute(`SELECT name FROM sqlite_master WHERE type = 'table'`);
  const tables = res.rows.map((r) => String(r.name)).filter((t) => !SKIP_TABLES.has(t) && !t.startsWith("sqlite_"));
  const deps = new Map<string, string[]>();
  for (const t of tables) {
    const fks = await src.execute(`SELECT "table" AS parent FROM pragma_foreign_key_list('${t.replace(/'/g, "''")}')`);
    deps.set(t, fks.rows.map((r) => String(r.parent)).filter((p) => p !== t && tables.includes(p)));
  }
  const ordered: string[] = [];
  const visit = (t: string, seen: Set<string>) => {
    if (ordered.includes(t) || seen.has(t)) return;
    seen.add(t);
    for (const p of deps.get(t) ?? []) visit(p, seen);
    ordered.push(t);
  };
  for (const t of tables) visit(t, new Set());
  return ordered;
}

const quote = (id: string) => `"${id.replace(/"/g, '""')}"`;

export async function copyLocal(src: Client, dst: Client): Promise<Record<string, number>> {
  // Refuse to overwrite a database that is already in use: only the unclaimed legacy user may exist.
  const users = await dst.execute(`SELECT COUNT(*) AS n FROM "User" WHERE passwordHash <> ''`);
  const words = await dst.execute(`SELECT COUNT(*) AS n FROM "Word"`);
  if (Number(users.rows[0].n) > 0 || Number(words.rows[0].n) > 0) {
    throw new Error("The Turso database already has accounts or words; refusing to copy over them.");
  }

  const counts: Record<string, number> = {};
  for (const table of await tablesInDependencyOrder(src)) {
    const rows = await src.execute(`SELECT * FROM ${quote(table)}`);
    const cols = rows.columns;
    const stmts: InStatement[] = rows.rows.map((row) => ({
      sql: `INSERT OR REPLACE INTO ${quote(table)} (${cols.map(quote).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
      args: cols.map((c) => row[c] ?? null),
    }));
    for (let i = 0; i < stmts.length; i += 200) await dst.batch(stmts.slice(i, i + 200), "write");
    counts[table] = stmts.length;
  }
  return counts;
}

async function main(argv: string[]) {
  const [command, file] = argv;
  const db = tursoClient();

  if (command === "migrate") {
    if (!db) return console.log("TURSO_DATABASE_URL not set: skipping Turso migrations (local SQLite).");
    const applied = await migrate(db);
    console.log(applied.length ? `Turso: applied ${applied.join(", ")}` : "Turso: database is up to date.");
    return;
  }

  if (command === "copy-local") {
    if (!db) throw new Error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN first.");
    if (!file || !fs.existsSync(file)) throw new Error("Usage: turso.js copy-local <path to local .db file>");
    await migrate(db);
    const src = createClient({ url: `file:${path.resolve(file)}` });
    const counts = await copyLocal(src, db);
    console.log("Copied rows:", counts);
    return;
  }

  throw new Error("Usage: turso.js migrate | copy-local <file.db>");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
