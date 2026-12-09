import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../app.js";
import { prisma } from "../db.js";
import { hashToken } from "../lib/auth.js";
import { createResetToken } from "../lib/passwordReset.js";
import {
  createUserDirect,
  fakeMailer,
  LEGACY_USER_ID,
  loginApp,
  newAgent,
  registerUser,
  setCookies,
} from "../../test/helpers.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const PREFIXES = ["/api", "/api/v1"] as const;
const PASSWORD = "correct-horse";
const NEW_PASSWORD = "brand-new-password";
const RESET_LINK_PREFIX = "http://localhost:5173/reset-password?token=";

const bearer = (token: string) => `Bearer ${token}`;

/** The token from the link in the n-th recorded reset mail. */
function tokenFromMail(index = 0): string {
  const msg = fakeMailer.sent[index];
  if (!msg) throw new Error(`No reset mail #${index} was sent`);
  const token = new URL(msg.link).searchParams.get("token");
  if (!token) throw new Error("Reset link has no token");
  return token;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(PREFIXES)("password reset under %s", (prefix) => {
  const requestReset = (body: unknown) => request(app).post(`${prefix}/auth/password-reset/request`).send(body as object);
  const confirmReset = (body: unknown) => request(app).post(`${prefix}/auth/password-reset/confirm`).send(body as object);
  const login = (password: string) =>
    request(app).post(`${prefix}/auth/login`).send({ username: "anna", password });

  describe("POST /auth/password-reset/request", () => {
    it("by username: 202 and exactly one mail to the user's email with an APP_URL reset link", async () => {
      await registerUser(newAgent(), {}, prefix);

      const res = await requestReset({ login: "anna" });

      expect(res.status).toBe(202);
      expect(res.body).toEqual({ ok: true });
      expect(fakeMailer.sent).toHaveLength(1);
      expect(fakeMailer.sent[0].to).toBe("anna@example.com");
      expect(fakeMailer.sent[0].username).toBe("anna");
      expect(fakeMailer.sent[0].link.startsWith(RESET_LINK_PREFIX)).toBe(true);
    });

    it.each(["anna@example.com", "ANNA@Example.COM", "  anna@example.com  ", "  ANNA  "])(
      "accepts the login %j in any case and with whitespace",
      async (loginValue) => {
        await registerUser(newAgent(), {}, prefix);
        const res = await requestReset({ login: loginValue });
        expect(res.status).toBe(202);
        expect(fakeMailer.sent.map((m) => m.to)).toEqual(["anna@example.com"]);
      },
    );

    it("stores only the hash of the mailed token, with a 30-minute expiry", async () => {
      await registerUser(newAgent(), {}, prefix);
      const before = Date.now();
      await requestReset({ login: "anna" });

      const token = tokenFromMail();
      const rows = await prisma.passwordResetToken.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe(hashToken(token));
      expect(rows[0].id).not.toBe(token);
      expect(rows[0].userId).toBe(LEGACY_USER_ID);
      const minutes = (rows[0].expiresAt.getTime() - before) / 60_000;
      expect(minutes).toBeGreaterThan(29.9);
      expect(minutes).toBeLessThanOrEqual(30.1);
    });

    it("unknown login: 202, nothing sent, nothing stored", async () => {
      const res = await requestReset({ login: "nobody" });
      expect(res.status).toBe(202);
      expect(res.body).toEqual({ ok: true });
      expect(fakeMailer.sent).toHaveLength(0);
      expect(await prisma.passwordResetToken.count()).toBe(0);
    });

    it("unclaimed legacy user: 202, no mail, no token", async () => {
      const res = await requestReset({ login: "learner" });
      expect(res.status).toBe(202);
      expect(fakeMailer.sent).toHaveLength(0);
      expect(await prisma.passwordResetToken.count()).toBe(0);
    });

    it("account without email in smtp mode: 202, no mail, no token, warning with the user id only", async () => {
      const oldie = await createUserDirect("oldie", "old-password-1");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

      const res = await requestReset({ login: "oldie" });

      expect(res.status).toBe(202);
      expect(fakeMailer.sent).toHaveLength(0);
      expect(await prisma.passwordResetToken.count()).toBe(0);
      expect(warn).toHaveBeenCalledTimes(1);
      const logged = warn.mock.calls.flat().join(" ");
      expect(logged).toContain(String(oldie.id));
      expect(logged).not.toContain("reset-password");
    });

    it("account without email in console (dev) mode: a token is created and the link is handed to the mailer", async () => {
      await createUserDirect("oldie", "old-password-1");
      fakeMailer.mode = "console";

      const res = await requestReset({ login: "oldie" });

      expect(res.status).toBe(202);
      expect(fakeMailer.sent).toHaveLength(1);
      expect(fakeMailer.sent[0]).toMatchObject({ to: null, username: "oldie" });
      expect(await prisma.passwordResetToken.count()).toBe(1);
    });

    it("answers unknown and known accounts with the same status and body", async () => {
      await registerUser(newAgent(), {}, prefix);
      await createUserDirect("oldie", "old-password-1");
      vi.spyOn(console, "warn").mockImplementation(() => {});

      const seen = new Set<string>();
      for (const l of ["anna", "anna@example.com", "nobody", "nobody@example.com", "learner", "oldie"]) {
        const res = await requestReset({ login: l });
        seen.add(JSON.stringify({ status: res.status, body: res.body, type: res.headers["content-type"] }));
      }

      expect([...seen]).toEqual([
        JSON.stringify({ status: 202, body: { ok: true }, type: "application/json; charset=utf-8" }),
      ]);
    });

    it("still answers 202 when the mailer rejects, and logs the error without the link", async () => {
      await registerUser(newAgent(), {}, prefix);
      vi.spyOn(fakeMailer, "sendPasswordReset").mockRejectedValueOnce(new Error("smtp down"));
      const error = vi.spyOn(console, "error").mockImplementation(() => {});

      const res = await requestReset({ login: "anna" });

      expect(res.status).toBe(202);
      expect(res.body).toEqual({ ok: true });
      await vi.waitFor(() => expect(error).toHaveBeenCalledWith("Password reset mail failed:", "smtp down"));
      expect(error.mock.calls.flat().join(" ")).not.toContain("reset-password");
    });

    it("answers 202 without waiting for a slow mailer", async () => {
      await registerUser(newAgent(), {}, prefix);
      let release!: () => void;
      const pending = new Promise<void>((resolve) => (release = resolve));
      const send = vi.spyOn(fakeMailer, "sendPasswordReset").mockReturnValueOnce(pending);

      const res = await requestReset({ login: "anna" });

      expect(res.status).toBe(202);
      expect(send).toHaveBeenCalledTimes(1);
      release();
      await pending;
    });

    it("never logs the token or link", async () => {
      await registerUser(newAgent(), {}, prefix);
      const spies = [
        vi.spyOn(console, "log").mockImplementation(() => {}),
        vi.spyOn(console, "warn").mockImplementation(() => {}),
        vi.spyOn(console, "error").mockImplementation(() => {}),
        vi.spyOn(console, "info").mockImplementation(() => {}),
      ];

      await requestReset({ login: "anna" });
      const token = tokenFromMail();

      const logged = spies
        .flatMap((s) => s.mock.calls.flat() as unknown[])
        .map(String)
        .join(" ");
      expect(logged).not.toContain(token);
      expect(logged).not.toContain("reset-password");
    });

    it.each([
      ["missing login", {}],
      ["empty login", { login: "" }],
      ["whitespace login", { login: "   " }],
      ["login over 254 chars", { login: "a".repeat(255) }],
      ["non-string login", { login: 42 }],
    ])("rejects %s with 400", async (_label, body) => {
      const res = await requestReset(body);
      expect(res.status).toBe(400);
      expect(fakeMailer.sent).toHaveLength(0);
    });

    describe('mailer mode "unavailable" (production without SMTP)', () => {
      it.each([
        ["a known username", { login: "anna" }],
        ["a known email", { login: "anna@example.com" }],
        ["an unknown login", { login: "nobody" }],
        ["an invalid body", {}],
      ])("answers 503 for %s, stores no token and warns without echoing input", async (_label, body) => {
        await registerUser(newAgent(), {}, prefix);
        fakeMailer.mode = "unavailable";
        const send = vi.spyOn(fakeMailer, "sendPasswordReset");
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        const res = await requestReset(body);

        expect(res.status).toBe(503);
        expect(res.body).toEqual({ error: "Password reset by email is not available on this server" });
        expect(send).not.toHaveBeenCalled();
        expect(await prisma.passwordResetToken.count()).toBe(0);
        expect(warn).toHaveBeenCalled();
        const logged = warn.mock.calls.flat().join(" ");
        expect(logged).not.toContain("anna");
        expect(logged).not.toContain("nobody");
        expect(logged).not.toContain("token=");
      });
    });

    describe("rate limits", () => {
      it("answers the 4th request for one login within an hour with 429", async () => {
        await registerUser(newAgent(), {}, prefix);
        for (let i = 0; i < 3; i++) expect((await requestReset({ login: "anna" })).status).toBe(202);

        const res = await requestReset({ login: "ANNA" });

        expect(res.status).toBe(429);
        expect(fakeMailer.sent).toHaveLength(3);
      });

      it("limits unknown logins the same way (429 does not reveal account existence)", async () => {
        for (let i = 0; i < 3; i++) expect((await requestReset({ login: "nobody" })).status).toBe(202);
        expect((await requestReset({ login: "nobody" })).status).toBe(429);
      });

      it("silently drops a 4th request for the same account made by email instead of username", async () => {
        await registerUser(newAgent(), {}, prefix);
        for (let i = 0; i < 3; i++) await requestReset({ login: "anna" });

        const res = await requestReset({ login: "anna@example.com" });

        expect(res.status).toBe(202);
        expect(res.body).toEqual({ ok: true });
        expect(fakeMailer.sent).toHaveLength(3);
      });

      it("answers the 21st request from one IP with 429", async () => {
        for (let i = 0; i < 20; i++) expect((await requestReset({ login: `nobody${i}` })).status).toBe(202);
        expect((await requestReset({ login: "someone-else" })).status).toBe(429);
      });
    });
  });

  describe("POST /auth/password-reset/confirm", () => {
    it("valid token: 200 { user }, new password works, old one fails", async () => {
      await registerUser(newAgent(), {}, prefix);
      await requestReset({ login: "anna" });

      const res = await confirmReset({ token: tokenFromMail(), newPassword: NEW_PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ user: { id: LEGACY_USER_ID, username: "anna", email: "anna@example.com" } });
      expect((await login(PASSWORD)).status).toBe(401);
      expect((await login(NEW_PASSWORD)).status).toBe(200);
    });

    it("issues a new cookie session for web clients (no token in the body)", async () => {
      await registerUser(newAgent(), {}, prefix);
      await requestReset({ login: "anna" });
      const agent = newAgent();

      const res = await agent.post(`${prefix}/auth/password-reset/confirm`).send({ token: tokenFromMail(), newPassword: NEW_PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeUndefined();
      expect(setCookies(res).some((c) => c.startsWith("sid=") && /HttpOnly/i.test(c))).toBe(true);
      expect((await agent.get(`${prefix}/auth/me`)).body.username).toBe("anna");
    });

    it('issues a bearer token and no cookie for client "app"', async () => {
      await registerUser(newAgent(), {}, prefix);
      await requestReset({ login: "anna" });

      const res = await confirmReset({ token: tokenFromMail(), newPassword: NEW_PASSWORD, client: "app" });

      expect(res.status).toBe(200);
      expect(res.body.token).toMatch(/^[0-9a-f]{64}$/);
      expect(typeof res.body.expiresAt).toBe("string");
      expect(setCookies(res)).toEqual([]);
      const me = await request(app).get(`${prefix}/auth/me`).set("Authorization", bearer(res.body.token));
      expect(me.status).toBe(200);
    });

    it("logs out everywhere: earlier cookie and bearer sessions stop working", async () => {
      const { agent: browser } = await registerUser(newAgent(), {}, prefix);
      const { token: appToken } = (await loginApp("anna", PASSWORD, prefix)).body;
      await requestReset({ login: "anna" });

      const res = await confirmReset({ token: tokenFromMail(), newPassword: NEW_PASSWORD, client: "app" });

      expect(res.status).toBe(200);
      expect((await browser.get(`${prefix}/auth/me`)).status).toBe(401);
      expect((await request(app).get(`${prefix}/auth/me`).set("Authorization", bearer(appToken))).status).toBe(401);
      expect(await prisma.session.count({ where: { userId: LEGACY_USER_ID } })).toBe(1);
    });

    it("does not touch other users' sessions", async () => {
      await registerUser(newAgent(), {}, prefix);
      const { agent: ben } = await registerUser(newAgent(), { username: "ben", email: "ben@example.com" }, prefix);
      await requestReset({ login: "anna" });

      await confirmReset({ token: tokenFromMail(), newPassword: NEW_PASSWORD });

      expect((await ben.get(`${prefix}/auth/me`)).status).toBe(200);
    });

    it("deletes all reset tokens of the user", async () => {
      await registerUser(newAgent(), {}, prefix);
      await requestReset({ login: "anna" });
      await confirmReset({ token: tokenFromMail(), newPassword: NEW_PASSWORD });
      expect(await prisma.passwordResetToken.count({ where: { userId: LEGACY_USER_ID } })).toBe(0);
    });

    it("is single use: a reused token gets 400 and does not change the password again", async () => {
      await registerUser(newAgent(), {}, prefix);
      await requestReset({ login: "anna" });
      const token = tokenFromMail();
      expect((await confirmReset({ token, newPassword: NEW_PASSWORD })).status).toBe(200);

      const again = await confirmReset({ token, newPassword: "attacker-password" });

      expect(again.status).toBe(400);
      expect(again.body).toEqual({ error: "This reset link is invalid or has expired" });
      expect((await login(NEW_PASSWORD)).status).toBe(200);
      expect((await login("attacker-password")).status).toBe(401);
    });

    it("is single use under concurrency: of two simultaneous confirms exactly one succeeds", async () => {
      await registerUser(newAgent(), {}, prefix);
      await requestReset({ login: "anna" });
      const token = tokenFromMail();

      const [a, b] = await Promise.all([
        confirmReset({ token, newPassword: "password-from-a" }),
        confirmReset({ token, newPassword: "password-from-b" }),
      ]);

      expect([a.status, b.status].sort()).toEqual([200, 400]);
      const winner = a.status === 200 ? "password-from-a" : "password-from-b";
      const loser = a.status === 200 ? "password-from-b" : "password-from-a";
      expect((await login(winner)).status).toBe(200);
      expect((await login(loser)).status).toBe(401);
    });

    it("rejects an expired token with 400 and keeps the old password", async () => {
      await registerUser(newAgent(), {}, prefix);
      await requestReset({ login: "anna" });
      await prisma.passwordResetToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

      const res = await confirmReset({ token: tokenFromMail(), newPassword: NEW_PASSWORD });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "This reset link is invalid or has expired" });
      expect((await login(PASSWORD)).status).toBe(200);
    });

    it("rejects a token created more than 30 minutes ago", async () => {
      await registerUser(newAgent(), {}, prefix);
      const token = await createResetToken(LEGACY_USER_ID, prisma, new Date(Date.now() - 31 * 60_000));
      const res = await confirmReset({ token, newPassword: NEW_PASSWORD });
      expect(res.status).toBe(400);
    });

    it("rejects a random token with 400", async () => {
      await registerUser(newAgent(), {}, prefix);
      const res = await confirmReset({ token: "f".repeat(64), newPassword: NEW_PASSWORD });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "This reset link is invalid or has expired" });
    });

    it("rejects an older link after a newer one was requested", async () => {
      await registerUser(newAgent(), {}, prefix);
      await requestReset({ login: "anna" });
      await requestReset({ login: "anna" });

      expect((await confirmReset({ token: tokenFromMail(0), newPassword: NEW_PASSWORD })).status).toBe(400);
      expect((await confirmReset({ token: tokenFromMail(1), newPassword: NEW_PASSWORD })).status).toBe(200);
    });

    it("rejects a weak password with 400 without using up the token", async () => {
      await registerUser(newAgent(), {}, prefix);
      await requestReset({ login: "anna" });
      const token = tokenFromMail();

      const weak = await confirmReset({ token, newPassword: "short" });
      expect(weak.status).toBe(400);
      expect((await login(PASSWORD)).status).toBe(200);

      const ok = await confirmReset({ token, newPassword: NEW_PASSWORD });
      expect(ok.status).toBe(200);
    });

    it.each([
      ["missing token", { newPassword: NEW_PASSWORD }],
      ["empty token", { token: "", newPassword: NEW_PASSWORD }],
      ["token over 256 chars", { token: "a".repeat(257), newPassword: NEW_PASSWORD }],
      ["missing password", { token: "abc" }],
      ["unknown client", { token: "abc", newPassword: NEW_PASSWORD, client: "desktop" }],
    ])("rejects %s with 400", async (_label, body) => {
      const res = await confirmReset(body);
      expect(res.status).toBe(400);
    });

    it("answers the 21st confirm attempt from one IP with 429", async () => {
      for (let i = 0; i < 20; i++) expect((await confirmReset({})).status).toBe(400);
      const res = await confirmReset({ token: "abc", newPassword: NEW_PASSWORD });
      expect(res.status).toBe(429);
    });
  });
});
