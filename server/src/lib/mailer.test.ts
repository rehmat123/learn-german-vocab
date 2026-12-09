import nodemailer from "nodemailer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeMailer } from "../../test/helpers.js";
import {
  appUrl,
  createMailerFromEnv,
  DEFAULT_APP_URL,
  describeMailerConfig,
  getMailer,
  mailerModeFromEnv,
  passwordResetLink,
  passwordResetMail,
  setMailer,
  type OutgoingMail,
  type SmtpOptions,
  type TransportFactory,
} from "./mailer.js";

const SMTP_ENV = { SMTP_HOST: "smtp.example.com", MAIL_FROM: "Wortschatz <no-reply@example.com>" };
const LINK = "http://localhost:5173/reset-password?token=abc123";

/**
 * A transport factory backed by nodemailer's jsonTransport: it builds the full MIME message
 * as JSON and never opens a network connection.
 */
function jsonTransportFactory() {
  const options: SmtpOptions[] = [];
  const sent: { input: OutgoingMail; json: Record<string, unknown> }[] = [];
  const factory: TransportFactory = (opts) => {
    options.push(opts);
    const transport = nodemailer.createTransport({ jsonTransport: true });
    return {
      async sendMail(mail) {
        const info = await transport.sendMail(mail);
        sent.push({ input: mail, json: JSON.parse(String(info.message)) as Record<string, unknown> });
        return info;
      },
    };
  };
  return { factory, options, sent };
}

afterEach(() => {
  vi.restoreAllMocks();
  setMailer(fakeMailer);
});

describe("mailerModeFromEnv", () => {
  it.each([
    ["SMTP_HOST + MAIL_FROM", { ...SMTP_ENV }, "smtp"],
    ["SMTP_HOST + MAIL_FROM in production", { ...SMTP_ENV, NODE_ENV: "production" }, "smtp"],
    ["SMTP_HOST only", { SMTP_HOST: "smtp.example.com" }, "console"],
    ["MAIL_FROM only", { MAIL_FROM: "a@example.com" }, "console"],
    ["whitespace-only SMTP_HOST", { SMTP_HOST: "   ", MAIL_FROM: "a@example.com" }, "console"],
    ["nothing, NODE_ENV unset", {}, "console"],
    ["nothing, NODE_ENV=development", { NODE_ENV: "development" }, "console"],
    ["nothing, NODE_ENV=test", { NODE_ENV: "test" }, "console"],
    ["nothing, NODE_ENV=production", { NODE_ENV: "production" }, "unavailable"],
    ["SMTP_HOST only, NODE_ENV=production", { SMTP_HOST: "smtp.example.com", NODE_ENV: "production" }, "unavailable"],
  ] as const)("%s → %s", (_label, env, mode) => {
    expect(mailerModeFromEnv(env)).toBe(mode);
  });
});

describe("createMailerFromEnv: smtp", () => {
  it("passes the SMTP options to the transport factory (defaults: port 587, no TLS, no auth)", () => {
    const t = jsonTransportFactory();
    const mailer = createMailerFromEnv({ ...SMTP_ENV }, t.factory);
    expect(mailer.mode).toBe("smtp");
    expect(t.options).toEqual([{ host: "smtp.example.com", port: 587, secure: false, auth: undefined }]);
  });

  it("uses SMTP_PORT, SMTP_SECURE and SMTP_USER/SMTP_PASS when set", () => {
    const t = jsonTransportFactory();
    createMailerFromEnv(
      { ...SMTP_ENV, SMTP_PORT: "465", SMTP_SECURE: "true", SMTP_USER: "mailer", SMTP_PASS: "s3cret" },
      t.factory,
    );
    expect(t.options).toEqual([
      { host: "smtp.example.com", port: 465, secure: true, auth: { user: "mailer", pass: "s3cret" } },
    ]);
  });

  it("falls back to port 587 for a non-numeric SMTP_PORT", () => {
    const t = jsonTransportFactory();
    createMailerFromEnv({ ...SMTP_ENV, SMTP_PORT: "abc" }, t.factory);
    expect(t.options[0].port).toBe(587);
  });

  it("sends a reset mail with the right to, from, subject and the link in text and HTML", async () => {
    const t = jsonTransportFactory();
    const mailer = createMailerFromEnv({ ...SMTP_ENV }, t.factory);

    await mailer.sendPasswordReset({ to: "anna@example.com", username: "anna", link: LINK });

    expect(t.sent).toHaveLength(1);
    const { input, json } = t.sent[0];
    expect(input.to).toBe("anna@example.com");
    expect(input.from).toBe("Wortschatz <no-reply@example.com>");
    expect(json.subject).toBe("Reset your Wortschatz password");
    expect(JSON.stringify(json.to)).toContain("anna@example.com");
    expect(JSON.stringify(json.from)).toContain("no-reply@example.com");
    expect(json.text).toContain(LINK);
    expect(json.text).toContain("30 minutes");
    expect(String(json.html)).toContain(`href="${LINK}"`);
  });

  it("does not send anything for an account without an email and warns without the link", async () => {
    const t = jsonTransportFactory();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const mailer = createMailerFromEnv({ ...SMTP_ENV }, t.factory);

    await mailer.sendPasswordReset({ to: null, username: "anna", link: LINK });

    expect(t.sent).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).not.toContain(LINK);
    expect(logged).not.toContain("abc123");
  });

  it("propagates transport failures to the caller", async () => {
    const factory: TransportFactory = () => ({ sendMail: () => Promise.reject(new Error("connection refused")) });
    const mailer = createMailerFromEnv({ ...SMTP_ENV }, factory);
    await expect(mailer.sendPasswordReset({ to: "anna@example.com", username: "anna", link: LINK })).rejects.toThrow(
      "connection refused",
    );
  });
});

describe("createMailerFromEnv: console and unavailable", () => {
  it("console mode prints the username and the link and never builds a transport", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const factory = vi.fn<TransportFactory>();
    const mailer = createMailerFromEnv({ NODE_ENV: "development" }, factory);

    await mailer.sendPasswordReset({ to: null, username: "anna", link: LINK });

    expect(mailer.mode).toBe("console");
    expect(factory).not.toHaveBeenCalled();
    const printed = log.mock.calls.flat().join("\n");
    expect(printed).toContain("DEV ONLY");
    expect(printed).toContain("anna");
    expect(printed).toContain(LINK);
  });

  it("unavailable mode never prints a link and rejects if it is ever called", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const factory = vi.fn<TransportFactory>();
    const mailer = createMailerFromEnv({ NODE_ENV: "production" }, factory);

    expect(mailer.mode).toBe("unavailable");
    await expect(mailer.sendPasswordReset({ to: "anna@example.com", username: "anna", link: LINK })).rejects.toThrow(
      /not available/,
    );
    expect(factory).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });
});

describe("describeMailerConfig", () => {
  const secretEnv = { ...SMTP_ENV, SMTP_USER: "mailer-user-xyz", SMTP_PASS: "super-secret-pass" };

  it("describes smtp mode with host, port and sender", () => {
    expect(describeMailerConfig({ ...SMTP_ENV, SMTP_PORT: "465", SMTP_SECURE: "true" })).toEqual([
      "Mail: SMTP via smtp.example.com:465 (TLS), from Wortschatz <no-reply@example.com>.",
    ]);
  });

  it.each([
    ["development", { ...secretEnv }],
    ["production", { ...secretEnv, NODE_ENV: "production", APP_URL: "https://vocab.example.com" }],
  ])("never contains SMTP_USER or SMTP_PASS (%s)", (_label, env) => {
    const text = describeMailerConfig(env).join("\n");
    expect(text).not.toContain("super-secret-pass");
    expect(text).not.toContain("mailer-user-xyz");
  });

  it("marks console mode as DEV ONLY", () => {
    const lines = describeMailerConfig({});
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Mail: console \(DEV ONLY\)/);
  });

  it("warns that password reset is disabled in production without SMTP", () => {
    const lines = describeMailerConfig({ NODE_ENV: "production", APP_URL: "https://vocab.example.com" });
    expect(lines).toEqual(["WARNING: SMTP not configured and NODE_ENV=production; password reset is disabled."]);
  });

  it("warns about a partial SMTP configuration", () => {
    const lines = describeMailerConfig({ SMTP_HOST: "smtp.example.com" });
    expect(lines[0]).toMatch(/^WARNING: SMTP is only partly configured/);
    expect(lines.some((l) => l.startsWith("Mail: console"))).toBe(true);
  });

  it("warns in production when APP_URL is unset, and not in development", () => {
    const prod = describeMailerConfig({ ...SMTP_ENV, NODE_ENV: "production" });
    expect(prod.some((l) => l.startsWith("WARNING: APP_URL is not set"))).toBe(true);
    const dev = describeMailerConfig({ ...SMTP_ENV });
    expect(dev.some((l) => l.includes("APP_URL"))).toBe(false);
  });
});

describe("links and message content", () => {
  it("appUrl defaults to localhost:5173 and strips trailing slashes", () => {
    expect(appUrl({})).toBe(DEFAULT_APP_URL);
    expect(appUrl({ APP_URL: "  " })).toBe(DEFAULT_APP_URL);
    expect(appUrl({ APP_URL: "https://vocab.example.com//" })).toBe("https://vocab.example.com");
  });

  it("passwordResetLink builds APP_URL/reset-password?token=... and encodes the token", () => {
    expect(passwordResetLink("abc", { APP_URL: "https://vocab.example.com/" })).toBe(
      "https://vocab.example.com/reset-password?token=abc",
    );
    expect(passwordResetLink("a b&c", {})).toBe(`${DEFAULT_APP_URL}/reset-password?token=a%20b%26c`);
  });

  it("passwordResetMail escapes HTML in the username", () => {
    const mail = passwordResetMail("from@example.com", "to@example.com", "<script>x</script>", LINK);
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(mail.text).toContain("<script>x</script>");
  });
});

describe("getMailer / setMailer", () => {
  it("returns the injected mailer", () => {
    setMailer(fakeMailer);
    expect(getMailer()).toBe(fakeMailer);
  });

  it("creates the mailer from the environment after setMailer(undefined)", () => {
    // test.env has empty SMTP_HOST/MAIL_FROM and NODE_ENV=test → console. No mail is sent here.
    setMailer(undefined);
    const mailer = getMailer();
    expect(mailer).not.toBe(fakeMailer);
    expect(mailer.mode).toBe("console");
    expect(getMailer()).toBe(mailer);
  });
});
