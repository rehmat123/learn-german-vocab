import "dotenv/config";
import { prisma } from "../src/db.js";
import { seedWordsForUser } from "../src/lib/catalog.js";

// Without any account yet, create the legacy user (empty hash = cannot log in);
// the first registration claims it.
if ((await prisma.user.count()) === 0) {
  await prisma.user.create({ data: { id: 1, username: "learner", passwordHash: "" } });
}

// Re-seeding updates the text but keeps any cached/chosen image and progress, for every user.
const users = await prisma.user.findMany({ select: { id: true, username: true }, orderBy: { id: "asc" } });
for (const user of users) {
  const { created, updated } = await seedWordsForUser(user.id);
  console.log(`Seed done for ${user.username}: ${created} created, ${updated} updated.`);
}
await prisma.$disconnect();
