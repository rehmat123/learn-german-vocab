import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { app } from "../app.js";
import { prisma } from "../db.js";
import { hashToken, newSessionToken } from "../lib/auth.js";
import { loadSeedRows } from "../lib/catalog.js";
import {
  createUserDirect,
  LEGACY_USER_ID,
  loginApp,
  newAgent,
  registerUser,
  seedLegacyFixture,
  setCookies,
} from "../../test/helpers.js";

// scrypt (~50–100 ms per hash) and the catalog copy at registration make these tests slower than unit tests.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const PREFIXES = ["/api", "/api/v1"] as const;
const PASSWORD = "correct-horse";
const CATALOG_SIZE = loadSeedRows().length;

const sidCookie = (res: { headers: Record<string, unknown> }) => setCookies(res).find((c) => c.startsWith("sid="));
const bearer = (token: string) => `Bearer ${token}`;

type Method = "get" | "post" | "put" | "patch" | "delete";
const PROTECTED: [Method, string][] = [
  ["get", "/auth/me"],
  ["patch", "/auth/me"],
  ["post", "/auth/password"],
  ["get", "/words"],
  ["post", "/words"],
  ["get", "/words/1"],
  ["patch", "/words/1"],
  ["delete", "/words/1"],
  ["post", "/words/1/reset"],
  ["get", "/words/1/image"],
  ["post", "/words/1/learn"],
  ["get", "/topics"],
  ["get", "/images/search?q=haus"],
  ["get", "/session/today"],
  ["get", "/quiz/new?ids=1"],
  ["post", "/reviews"],
  ["get", "/stats"],
  ["get", "/settings"],
  ["put", "/settings"],
];

describe.each(PREFIXES)("auth routes under %s", (prefix) => {
  describe("POST /auth/register", () => {
    it("returns 201 { user } and an httpOnly SameSite=Lax session cookie, with no token in the body", async () => {
      const { res } = await registerUser(newAgent(), {}, prefix);

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ user: { id: LEGACY_USER_ID, username: "anna", email: "anna@example.com" } });
      const cookie = sidCookie(res);
      expect(cookie).toBeDefined();
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).toMatch(/Path=\//);
    });

    it("keeps the agent logged in through the cookie", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const me = await agent.get(`${prefix}/auth/me`);
      expect(me.status).toBe(200);
      expect(me.body).toEqual({ id: LEGACY_USER_ID, username: "anna", email: "anna@example.com" });
    });

    it('returns a bearer token and no cookie for client "app"', async () => {
      const before = Date.now();
      const { res } = await registerUser(newAgent(), { client: "app" }, prefix);

      expect(res.status).toBe(201);
      expect(res.body.user).toEqual({ id: LEGACY_USER_ID, username: "anna", email: "anna@example.com" });
      expect(res.body.token).toMatch(/^[0-9a-f]{64}$/);
      const days = (Date.parse(res.body.expiresAt) - before) / 86_400_000;
      expect(days).toBeGreaterThan(29.9);
      expect(days).toBeLessThan(30.1);
      expect(setCookies(res)).toEqual([]);

      const me = await request(app).get(`${prefix}/auth/me`).set("Authorization", bearer(res.body.token));
      expect(me.status).toBe(200);
      expect(me.body.username).toBe("anna");
    });

    it("stores the username and email trimmed and lowercased", async () => {
      const { res } = await registerUser(newAgent(), { username: "  Anna ", email: "  Anna@Example.COM " }, prefix);
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ username: "anna", email: "anna@example.com" });
      const row = await prisma.user.findUniqueOrThrow({ where: { id: res.body.user.id } });
      expect(row.email).toBe("anna@example.com");
      expect(row.passwordHash).toMatch(/^scrypt\$/);
      expect(row.passwordHash).not.toContain(PASSWORD);
    });

    it("rejects a duplicate username in another case or with whitespace with 409", async () => {
      await registerUser(newAgent(), {}, prefix);
      const { res } = await registerUser(newAgent(), { username: " ANNA ", email: "other@example.com" }, prefix);
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "That username is taken" });
    });

    it("rejects a duplicate email in another case or with whitespace with 409", async () => {
      await registerUser(newAgent(), {}, prefix);
      const { res } = await registerUser(newAgent(), { username: "ben", email: "  ANNA@example.com " }, prefix);
      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "That email is already in use" });
      expect(await prisma.user.count({ where: { username: "ben" } })).toBe(0);
    });

    it.each([
      ["missing email", { email: undefined }],
      ["empty email", { email: "" }],
      ["invalid email", { email: "not-an-email" }],
      ["email over 254 chars", { email: `${"a".repeat(250)}@example.com` }],
      ["too short username", { username: "ab" }],
      ["username with invalid characters", { username: "anna smith!" }],
      ["username over 32 chars", { username: "a".repeat(33) }],
      ["short password", { password: "short" }],
      ["password over 128 chars", { password: "x".repeat(129) }],
      ["unknown client", { client: "desktop" }],
    ])("rejects %s with 400 and creates no account", async (_label, overrides) => {
      const body = { username: "anna", email: "anna@example.com", password: PASSWORD, ...overrides };
      const res = await request(app).post(`${prefix}/auth/register`).send(body);
      expect(res.status).toBe(400);
      expect(typeof res.body.error).toBe("string");
      expect(Array.isArray(res.body.issues)).toBe(true);
      expect(await prisma.user.count()).toBe(1); // only the unclaimed legacy user
    });

    it("rejects a non-JSON-object body with 400", async () => {
      const res = await request(app).post(`${prefix}/auth/register`).send([]);
      expect(res.status).toBe(400);
    });
  });

  describe("legacy claim (first registration)", () => {
    it("claims user 1 and keeps its words, progress, review logs and setting, and sets the email", async () => {
      const { seedWord, customWord } = await seedLegacyFixture();
      const { agent, res } = await registerUser(newAgent(), {}, prefix);

      expect(res.status).toBe(201);
      expect(res.body.user).toEqual({ id: LEGACY_USER_ID, username: "anna", email: "anna@example.com" });

      const user = await prisma.user.findUniqueOrThrow({ where: { id: LEGACY_USER_ID } });
      expect(user.newWordsPerDay).toBe(7);
      expect(user.email).toBe("anna@example.com");
      expect(user.passwordHash).not.toBe("");

      // Catalog topped up: every catalog word once, plus the custom word; the fixture word is not duplicated.
      expect(await prisma.word.count({ where: { userId: LEGACY_USER_ID } })).toBe(CATALOG_SIZE + 1);
      expect(await prisma.word.count({ where: { userId: LEGACY_USER_ID, key: seedWord.key } })).toBe(1);
      const kept = await prisma.word.findUniqueOrThrow({ where: { id: seedWord.id }, include: { progress: true } });
      expect(kept.progress).toMatchObject({ intervalDays: 6, repetitions: 2, correctCount: 2 });
      expect(await prisma.reviewLog.count({ where: { wordId: seedWord.id } })).toBe(2);
      expect(await prisma.word.findUnique({ where: { id: customWord.id } })).not.toBeNull();

      // The claimed data is visible through the API.
      const settings = await agent.get(`${prefix}/settings`);
      expect(settings.body).toEqual({ newWordsPerDay: 7 });
      const stats = await agent.get(`${prefix}/stats`);
      expect(stats.body).toMatchObject({ totalWords: CATALOG_SIZE + 1, learned: 1, newWordsPerDay: 7 });
      const custom = await agent.get(`${prefix}/words/${customWord.id}`);
      expect(custom.status).toBe(200);
      expect(custom.body.german).toBe("Testwort");
    });

    it("gives the first account the full catalog even without legacy data", async () => {
      const { res } = await registerUser(newAgent(), {}, prefix);
      expect(res.body.user.id).toBe(LEGACY_USER_ID);
      expect(await prisma.word.count({ where: { userId: LEGACY_USER_ID } })).toBe(CATALOG_SIZE);
    });

    it("gives the second user a new id, a fresh catalog, no progress and the default setting", async () => {
      await seedLegacyFixture();
      await registerUser(newAgent(), {}, prefix);
      const { agent, res } = await registerUser(newAgent(), { username: "ben", email: "ben@example.com" }, prefix);

      expect(res.status).toBe(201);
      expect(res.body.user.id).toBe(2);
      expect(await prisma.word.count({ where: { userId: 2 } })).toBe(CATALOG_SIZE);
      expect(await prisma.word.count({ where: { userId: 2, source: "custom" } })).toBe(0);
      expect(await prisma.progress.count({ where: { word: { userId: 2 } } })).toBe(0);
      expect(await prisma.reviewLog.count({ where: { word: { userId: 2 } } })).toBe(0);

      const stats = await agent.get(`${prefix}/stats`);
      expect(stats.body).toMatchObject({ totalWords: CATALOG_SIZE, learned: 0, newWordsPerDay: 5, accuracy: null });
      // The legacy user's data is unchanged by the second registration.
      expect(await prisma.word.count({ where: { userId: LEGACY_USER_ID } })).toBe(CATALOG_SIZE + 1);
    });
  });

  describe("POST /auth/login", () => {
    it("returns 200 { user } with a session cookie and no token for web clients", async () => {
      await registerUser(newAgent(), {}, prefix);
      const agent = newAgent();
      const res = await agent.post(`${prefix}/auth/login`).send({ username: "anna", password: PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ user: { id: LEGACY_USER_ID, username: "anna", email: "anna@example.com" } });
      expect(sidCookie(res)).toMatch(/HttpOnly/i);
      expect((await agent.get(`${prefix}/auth/me`)).status).toBe(200);
    });

    it('returns a token and no cookie for client "app"', async () => {
      await registerUser(newAgent(), {}, prefix);
      const res = await loginApp("anna", PASSWORD, prefix);
      expect(res.status).toBe(200);
      expect(res.body.user.username).toBe("anna");
      expect(res.body.token).toMatch(/^[0-9a-f]{64}$/);
      expect(typeof res.body.expiresAt).toBe("string");
      expect(setCookies(res)).toEqual([]);
    });

    it("normalises the username (case and whitespace)", async () => {
      await registerUser(newAgent(), {}, prefix);
      const res = await request(app).post(`${prefix}/auth/login`).send({ username: "  ANNA ", password: PASSWORD });
      expect(res.status).toBe(200);
    });

    it("gives the same 401 message for a wrong password and an unknown user", async () => {
      await registerUser(newAgent(), {}, prefix);
      const wrong = await request(app).post(`${prefix}/auth/login`).send({ username: "anna", password: "wrong-pass" });
      const unknown = await request(app).post(`${prefix}/auth/login`).send({ username: "nobody", password: PASSWORD });

      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body).toEqual({ error: "Wrong username or password" });
      expect(unknown.body).toEqual(wrong.body);
      expect(setCookies(wrong)).toEqual([]);
    });

    it("never logs in the unclaimed legacy user", async () => {
      for (const password of ["", " ", "anything-at-all"]) {
        const res = await request(app).post(`${prefix}/auth/login`).send({ username: "learner", password });
        expect([400, 401]).toContain(res.status);
      }
      const res = await request(app).post(`${prefix}/auth/login`).send({ username: "learner", password: "x" });
      expect(res.status).toBe(401);
      expect(await prisma.session.count()).toBe(0);
    });

    it("logs in an older account without email; me returns email null", async () => {
      await createUserDirect("oldie", "old-password-1");
      const agent = newAgent();
      const res = await agent.post(`${prefix}/auth/login`).send({ username: "oldie", password: "old-password-1" });

      expect(res.status).toBe(200);
      expect(res.body.user).toEqual({ id: 2, username: "oldie", email: null });
      const me = await agent.get(`${prefix}/auth/me`);
      expect(me.body).toEqual({ id: 2, username: "oldie", email: null });
    });

    it.each([
      ["missing password", { username: "anna" }],
      ["empty username", { username: "", password: PASSWORD }],
      ["empty body", {}],
    ])("rejects %s with 400", async (_label, body) => {
      const res = await request(app).post(`${prefix}/auth/login`).send(body);
      expect(res.status).toBe(400);
    });

    it("removes the user's expired sessions when a new one is created", async () => {
      await registerUser(newAgent(), {}, prefix);
      await prisma.session.create({
        data: { id: "expired-session", userId: LEGACY_USER_ID, expiresAt: new Date(Date.now() - 1000) },
      });

      await loginApp("anna", PASSWORD, prefix);

      expect(await prisma.session.findUnique({ where: { id: "expired-session" } })).toBeNull();
    });
  });

  describe("POST /auth/logout", () => {
    it("ends only the current cookie session and clears the cookie", async () => {
      const { agent: first } = await registerUser(newAgent(), {}, prefix);
      const second = newAgent();
      await second.post(`${prefix}/auth/login`).send({ username: "anna", password: PASSWORD });

      const res = await first.post(`${prefix}/auth/logout`);

      expect(res.status).toBe(204);
      expect(sidCookie(res)).toMatch(/sid=;/);
      expect((await first.get(`${prefix}/auth/me`)).status).toBe(401);
      expect((await second.get(`${prefix}/auth/me`)).status).toBe(200);
      expect(await prisma.session.count()).toBe(1);
    });

    it("ends a bearer session without sending a Set-Cookie", async () => {
      await registerUser(newAgent(), {}, prefix);
      const { token } = (await loginApp("anna", PASSWORD, prefix)).body;

      const res = await request(app).post(`${prefix}/auth/logout`).set("Authorization", bearer(token));

      expect(res.status).toBe(204);
      expect(setCookies(res)).toEqual([]);
      const me = await request(app).get(`${prefix}/auth/me`).set("Authorization", bearer(token));
      expect(me.status).toBe(401);
    });

    it("with both bearer and cookie, ends only the bearer session", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const { token } = (await loginApp("anna", PASSWORD, prefix)).body;

      await agent.post(`${prefix}/auth/logout`).set("Authorization", bearer(token));

      expect((await request(app).get(`${prefix}/auth/me`).set("Authorization", bearer(token))).status).toBe(401);
      expect((await agent.get(`${prefix}/auth/me`)).status).toBe(200);
    });

    it("answers 204 without any session and with an unknown token", async () => {
      expect((await request(app).post(`${prefix}/auth/logout`)).status).toBe(204);
      const res = await request(app).post(`${prefix}/auth/logout`).set("Authorization", bearer("unknown"));
      expect(res.status).toBe(204);
    });
  });

  describe("GET /auth/me", () => {
    it("returns 401 JSON without a session", async () => {
      const res = await request(app).get(`${prefix}/auth/me`);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "Please log in" });
    });

    it("does not expose the password hash", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const me = await agent.get(`${prefix}/auth/me`);
      expect(Object.keys(me.body).sort()).toEqual(["email", "id", "username"]);
    });
  });

  describe("PATCH /auth/me (email change)", () => {
    it("updates the email (trimmed, lowercased) with the correct current password", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const res = await agent
        .patch(`${prefix}/auth/me`)
        .send({ email: "  Anna.New@Example.COM ", currentPassword: PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: LEGACY_USER_ID, username: "anna", email: "anna.new@example.com" });
      expect((await agent.get(`${prefix}/auth/me`)).body.email).toBe("anna.new@example.com");
    });

    it("rejects a missing current password with 400", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const res = await agent.patch(`${prefix}/auth/me`).send({ email: "new@example.com" });
      expect(res.status).toBe(400);
      expect((await agent.get(`${prefix}/auth/me`)).body.email).toBe("anna@example.com");
    });

    it("rejects a wrong current password with 400 (not 401) and leaves the email unchanged", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const res = await agent.patch(`${prefix}/auth/me`).send({ email: "new@example.com", currentPassword: "wrong-pass" });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "Current password is wrong" });
      expect((await agent.get(`${prefix}/auth/me`)).body.email).toBe("anna@example.com");
    });

    it.each([
      ["null", null],
      ["empty string", ""],
      ["invalid address", "nope"],
    ])("rejects email %s with 400 (the email cannot be cleared)", async (_label, email) => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const res = await agent.patch(`${prefix}/auth/me`).send({ email, currentPassword: PASSWORD });
      expect(res.status).toBe(400);
      expect((await agent.get(`${prefix}/auth/me`)).body.email).toBe("anna@example.com");
    });

    it("rejects an email used by another account (any case) with 409", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      await registerUser(newAgent(), { username: "ben", email: "ben@example.com" }, prefix);

      const res = await agent.patch(`${prefix}/auth/me`).send({ email: "BEN@example.com", currentPassword: PASSWORD });

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "That email is already in use" });
      expect((await agent.get(`${prefix}/auth/me`)).body.email).toBe("anna@example.com");
    });

    it("accepts the own current email unchanged", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const res = await agent.patch(`${prefix}/auth/me`).send({ email: "ANNA@example.com", currentPassword: PASSWORD });
      expect(res.status).toBe(200);
      expect(res.body.email).toBe("anna@example.com");
    });

    it("lets an older account without email add one", async () => {
      await createUserDirect("oldie", "old-password-1");
      const agent = newAgent();
      await agent.post(`${prefix}/auth/login`).send({ username: "oldie", password: "old-password-1" });

      const res = await agent.patch(`${prefix}/auth/me`).send({ email: "oldie@example.com", currentPassword: "old-password-1" });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: 2, username: "oldie", email: "oldie@example.com" });
    });

    it("works with a bearer token", async () => {
      await registerUser(newAgent(), {}, prefix);
      const { token } = (await loginApp("anna", PASSWORD, prefix)).body;
      const res = await request(app)
        .patch(`${prefix}/auth/me`)
        .set("Authorization", bearer(token))
        .send({ email: "app@example.com", currentPassword: PASSWORD });
      expect(res.status).toBe(200);
      expect(res.body.email).toBe("app@example.com");
    });
  });

  describe("POST /auth/password (change password)", () => {
    it("web: answers 204 with a new cookie, ends the other sessions and swaps the password", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const other = newAgent();
      await other.post(`${prefix}/auth/login`).send({ username: "anna", password: PASSWORD });

      const res = await agent.post(`${prefix}/auth/password`).send({ currentPassword: PASSWORD, newPassword: "new-password-1" });

      expect(res.status).toBe(204);
      expect(sidCookie(res)).toBeDefined();
      expect((await agent.get(`${prefix}/auth/me`)).status).toBe(200);
      expect((await other.get(`${prefix}/auth/me`)).status).toBe(401);
      expect(await prisma.session.count()).toBe(1);

      const oldLogin = await request(app).post(`${prefix}/auth/login`).send({ username: "anna", password: PASSWORD });
      expect(oldLogin.status).toBe(401);
      const newLogin = await request(app).post(`${prefix}/auth/login`).send({ username: "anna", password: "new-password-1" });
      expect(newLogin.status).toBe(200);
    });

    it("bearer: answers 200 { token, expiresAt } without a cookie, and every old token stops working", async () => {
      await registerUser(newAgent(), {}, prefix);
      const first = (await loginApp("anna", PASSWORD, prefix)).body.token as string;
      const second = (await loginApp("anna", PASSWORD, prefix)).body.token as string;

      const res = await request(app)
        .post(`${prefix}/auth/password`)
        .set("Authorization", bearer(first))
        .send({ currentPassword: PASSWORD, newPassword: "new-password-1" });

      expect(res.status).toBe(200);
      expect(res.body.token).toMatch(/^[0-9a-f]{64}$/);
      expect(typeof res.body.expiresAt).toBe("string");
      expect(setCookies(res)).toEqual([]);
      for (const old of [first, second]) {
        expect((await request(app).get(`${prefix}/auth/me`).set("Authorization", bearer(old))).status).toBe(401);
      }
      const me = await request(app).get(`${prefix}/auth/me`).set("Authorization", bearer(res.body.token));
      expect(me.status).toBe(200);
    });

    it("rejects a wrong current password with 400 and keeps the password and sessions", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const res = await agent.post(`${prefix}/auth/password`).send({ currentPassword: "wrong-pass", newPassword: "new-password-1" });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "Current password is wrong" });
      expect((await agent.get(`${prefix}/auth/me`)).status).toBe(200);
      const login = await request(app).post(`${prefix}/auth/login`).send({ username: "anna", password: PASSWORD });
      expect(login.status).toBe(200);
    });

    it("rejects a new password equal to the current one with 400", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const res = await agent.post(`${prefix}/auth/password`).send({ currentPassword: PASSWORD, newPassword: PASSWORD });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "New password must be different" });
    });

    it("rejects a weak new password with 400", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const res = await agent.post(`${prefix}/auth/password`).send({ currentPassword: PASSWORD, newPassword: "short" });
      expect(res.status).toBe(400);
    });
  });

  describe("sessions and protected routes", () => {
    it.each(PROTECTED)("%s %s answers 401 JSON without auth", async (method, path) => {
      const res = await request(app)[method](`${prefix}${path}`);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "Please log in" });
    });

    it.each(PROTECTED)("%s %s answers 401 with a garbage bearer token", async (method, path) => {
      const res = await request(app)[method](`${prefix}${path}`).set("Authorization", bearer("garbage"));
      expect(res.status).toBe(401);
    });

    it("rejects an unknown sid cookie with 401", async () => {
      const res = await request(app).get(`${prefix}/stats`).set("Cookie", `sid=${newSessionToken()}`);
      expect(res.status).toBe(401);
    });

    it.each(["cookie", "bearer"] as const)("rejects an expired session (%s) with 401 and deletes its row", async (via) => {
      await registerUser(newAgent(), {}, prefix);
      const token = newSessionToken();
      await prisma.session.create({
        data: { id: hashToken(token), userId: LEGACY_USER_ID, expiresAt: new Date(Date.now() - 1000) },
      });

      const req = request(app).get(`${prefix}/auth/me`);
      const res = await (via === "cookie" ? req.set("Cookie", `sid=${token}`) : req.set("Authorization", bearer(token)));

      expect(res.status).toBe(401);
      expect(await prisma.session.findUnique({ where: { id: hashToken(token) } })).toBeNull();
    });

    it("does not accept the stored hash as a token", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      expect((await agent.get(`${prefix}/auth/me`)).status).toBe(200);
      const [row] = await prisma.session.findMany();
      const res = await request(app).get(`${prefix}/auth/me`).set("Authorization", bearer(row.id));
      expect(res.status).toBe(401);
    });
  });

  describe("bearer tokens", () => {
    it("work on protected data routes", async () => {
      await registerUser(newAgent(), {}, prefix);
      const { token } = (await loginApp("anna", PASSWORD, prefix)).body;
      for (const path of ["/words", "/topics", "/stats", "/settings", "/session/today"]) {
        const res = await request(app).get(`${prefix}${path}`).set("Authorization", bearer(token));
        expect(res.status, path).toBe(200);
      }
    });

    it("accept the scheme in any case", async () => {
      await registerUser(newAgent(), {}, prefix);
      const { token } = (await loginApp("anna", PASSWORD, prefix)).body;
      const res = await request(app).get(`${prefix}/auth/me`).set("Authorization", `bEaReR ${token}`);
      expect(res.status).toBe(200);
    });

    it("win over a cookie of another user", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      await registerUser(newAgent(), { username: "ben", email: "ben@example.com" }, prefix);
      const { token } = (await loginApp("ben", PASSWORD, prefix)).body;

      const res = await agent.get(`${prefix}/auth/me`).set("Authorization", bearer(token));

      expect(res.status).toBe(200);
      expect(res.body.username).toBe("ben");
    });

    it("an invalid bearer token is not rescued by a valid cookie", async () => {
      const { agent } = await registerUser(newAgent(), {}, prefix);
      const res = await agent.get(`${prefix}/auth/me`).set("Authorization", bearer("garbage"));
      expect(res.status).toBe(401);
    });
  });
});

describe("/api and /api/v1 mounts", () => {
  it("serves public auth routes under /api/v1 without a session (v1 is mounted before /api)", async () => {
    const reg = await registerUser(newAgent(), {}, "/api/v1");
    expect(reg.res.status).toBe(201);
    const login = await request(app).post("/api/v1/auth/login").send({ username: "anna", password: PASSWORD });
    expect(login.status).toBe(200);
    const reset = await request(app).post("/api/v1/auth/password-reset/request").send({ login: "anna" });
    expect(reset.status).toBe(202);
    const confirm = await request(app)
      .post("/api/v1/auth/password-reset/confirm")
      .send({ token: "nope", newPassword: "new-password-1" });
    expect(confirm.status).toBe(400);
  });

  it("a session from one prefix works on the other", async () => {
    const { agent } = await registerUser(newAgent(), {}, "/api");
    expect((await agent.get("/api/v1/auth/me")).status).toBe(200);

    const { token } = (await loginApp("anna", PASSWORD, "/api/v1")).body;
    const res = await request(app).get("/api/stats").set("Authorization", bearer(token));
    expect(res.status).toBe(200);
  });

  it("does not send X-Powered-By", async () => {
    const res = await request(app).get("/api/v1/auth/me");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("rate limits", () => {
  it("answers the 21st registration attempt from one IP with JSON 429", async () => {
    for (let i = 0; i < 20; i++) {
      const res = await request(app).post("/api/v1/auth/register").send({});
      expect(res.status).toBe(400);
    }
    const res = await request(app).post("/api/v1/auth/register").send({});
    expect(res.status).toBe(429);
    expect(res.body.error).toMatch(/Too many attempts/);
  });

  it("blocks login for a username after 10 failures, even with the right password", async () => {
    await registerUser(newAgent(), {}, "/api/v1");
    for (let i = 0; i < 10; i++) {
      const res = await request(app).post("/api/v1/auth/login").send({ username: "anna", password: "wrong-pass" });
      expect(res.status).toBe(401);
    }
    const blocked = await request(app).post("/api/v1/auth/login").send({ username: "anna", password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/Too many attempts/);

    // Another username from the same IP is not blocked yet.
    const other = await request(app).post("/api/v1/auth/login").send({ username: "ben", password: "wrong-pass" });
    expect(other.status).toBe(401);
  });

  it("clears the per-username failure count after a successful login", async () => {
    await registerUser(newAgent(), {}, "/api/v1");
    const fail = () => request(app).post("/api/v1/auth/login").send({ username: "anna", password: "wrong-pass" });

    for (let i = 0; i < 9; i++) expect((await fail()).status).toBe(401);
    expect((await loginApp("anna", PASSWORD, "/api/v1")).status).toBe(200);
    for (let i = 0; i < 10; i++) expect((await fail()).status).toBe(401);
    expect((await fail()).status).toBe(429);
  });

  it("does not count successful logins", async () => {
    await registerUser(newAgent(), {}, "/api/v1");
    for (let i = 0; i < 12; i++) expect((await loginApp("anna", PASSWORD, "/api/v1")).status).toBe(200);
  });

  it("blocks email changes after 10 wrong current passwords", async () => {
    const { agent } = await registerUser(newAgent(), {}, "/api/v1");
    for (let i = 0; i < 10; i++) {
      const res = await agent.patch("/api/v1/auth/me").send({ email: "x@example.com", currentPassword: "wrong-pass" });
      expect(res.status).toBe(400);
    }
    const res = await agent.patch("/api/v1/auth/me").send({ email: "x@example.com", currentPassword: PASSWORD });
    expect(res.status).toBe(429);
    expect((await agent.get("/api/v1/auth/me")).body.email).toBe("anna@example.com");
  });

  it("blocks password changes after 10 wrong current passwords, even with the right one", async () => {
    const { agent } = await registerUser(newAgent(), {}, "/api/v1");
    const change = (currentPassword: string) =>
      agent.post("/api/v1/auth/password").send({ currentPassword, newPassword: "new-password-1" });

    for (let i = 0; i < 10; i++) expect((await change("wrong-pass")).status).toBe(400);
    const blocked = await change(PASSWORD);

    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/Too many attempts/);
    // Nothing changed: the session still works and the old password still logs in.
    expect((await agent.get("/api/v1/auth/me")).status).toBe(200);
    expect((await loginApp("anna", PASSWORD, "/api/v1")).status).toBe(200);
  });

  it("email change and password change share one wrong-current-password budget", async () => {
    const { agent } = await registerUser(newAgent(), {}, "/api/v1");
    for (let i = 0; i < 5; i++) {
      const res = await agent.patch("/api/v1/auth/me").send({ email: "x@example.com", currentPassword: "wrong-pass" });
      expect(res.status).toBe(400);
    }
    for (let i = 0; i < 5; i++) {
      const res = await agent
        .post("/api/v1/auth/password")
        .send({ currentPassword: "wrong-pass", newPassword: "new-password-1" });
      expect(res.status).toBe(400);
    }

    const password = await agent.post("/api/v1/auth/password").send({ currentPassword: PASSWORD, newPassword: "new-password-1" });
    const email = await agent.patch("/api/v1/auth/me").send({ email: "x@example.com", currentPassword: PASSWORD });
    expect(password.status).toBe(429);
    expect(email.status).toBe(429);
  });

  it("does not count correct current passwords", async () => {
    const { agent } = await registerUser(newAgent(), {}, "/api/v1");
    for (let i = 0; i < 11; i++) {
      const res = await agent.patch("/api/v1/auth/me").send({ email: "anna@example.com", currentPassword: PASSWORD });
      expect(res.status).toBe(200);
    }
  });

  it("a concurrent burst of wrong logins cannot exceed the per-username limit", async () => {
    await registerUser(newAgent(), {}, "/api/v1");
    const burst = await Promise.all(
      Array.from({ length: 15 }, () =>
        request(app).post("/api/v1/auth/login").send({ username: "anna", password: "wrong-pass" }),
      ),
    );
    const statuses = burst.map((r) => r.status);

    expect(statuses.filter((s) => s !== 429).length).toBeLessThanOrEqual(10);
    expect(statuses.filter((s) => s === 401)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
    // The budget is used up, so even the right password is refused now.
    expect((await loginApp("anna", PASSWORD, "/api/v1")).status).toBe(429);
  });

  it("a concurrent burst of wrong current passwords cannot exceed the limit", async () => {
    const { agent } = await registerUser(newAgent(), {}, "/api/v1");
    const burst = await Promise.all(
      Array.from({ length: 15 }, () =>
        agent.post("/api/v1/auth/password").send({ currentPassword: "wrong-pass", newPassword: "new-password-1" }),
      ),
    );
    const statuses = burst.map((r) => r.status);

    expect(statuses.filter((s) => s === 400)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
  });
});
