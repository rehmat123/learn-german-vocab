-- Hand-edited migration: adds users + sessions and moves all existing single-user data
-- (words, and through them progress and review logs, plus the newWordsPerDay setting)
-- onto a "legacy" user (id 1, username 'learner', empty password hash = cannot log in).
-- The first account registered later claims this user.
-- Statement order matters: the User row is inserted from "Settings" BEFORE "Settings" is dropped.

-- CreateTable
CREATE TABLE "User" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "newWordsPerDay" INTEGER NOT NULL DEFAULT 5,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" INTEGER NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- Data: legacy user owning all existing data, keeps the old newWordsPerDay setting.
-- createdAt is stored as Unix milliseconds, the format Prisma itself writes for SQLite DateTime.
INSERT INTO "User" ("id", "username", "passwordHash", "newWordsPerDay", "createdAt")
SELECT 1, 'learner', '', COALESCE((SELECT "newWordsPerDay" FROM "Settings" WHERE "id" = 1), 5),
       CAST(strftime('%s', 'now') AS INTEGER) * 1000;

-- DropTable (only after the INSERT above has read from it)
PRAGMA foreign_keys=off;
DROP TABLE "Settings";
PRAGMA foreign_keys=on;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Word" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "userId" INTEGER NOT NULL,
    "german" TEXT NOT NULL,
    "article" TEXT,
    "english" TEXT NOT NULL,
    "partOfSpeech" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'B1',
    "topic" TEXT NOT NULL,
    "sentenceDe" TEXT NOT NULL,
    "sentenceEn" TEXT NOT NULL,
    "imageQuery" TEXT NOT NULL,
    "imageUrl" TEXT,
    "imageCredit" TEXT,
    "imageCreditUrl" TEXT,
    "source" TEXT NOT NULL DEFAULT 'seed',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "key" TEXT NOT NULL,
    CONSTRAINT "Word_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Word" ("id", "userId", "german", "article", "english", "partOfSpeech", "level", "topic", "sentenceDe", "sentenceEn", "imageQuery", "imageUrl", "imageCredit", "imageCreditUrl", "source", "createdAt", "key")
SELECT "id", 1, "german", "article", "english", "partOfSpeech", "level", "topic", "sentenceDe", "sentenceEn", "imageQuery", "imageUrl", "imageCredit", "imageCreditUrl", "source", "createdAt", "key" FROM "Word";
DROP TABLE "Word";
ALTER TABLE "new_Word" RENAME TO "Word";
CREATE INDEX "Word_userId_idx" ON "Word"("userId");
CREATE UNIQUE INDEX "Word_userId_key_key" ON "Word"("userId", "key");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
