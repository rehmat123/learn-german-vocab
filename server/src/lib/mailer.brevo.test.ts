import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeMailer } from "../../test/helpers.js";
import {
  BREVO_SEND_URL,
  createMailerFromEnv,
  deliversEmail,
  describeMailerConfig,
  mailerModeFromEnv,
  parseSender,
  setMailer,
  type FetchLike,
  type TransportFactory,
} from "./mailer.js";

const BREVO_ENV = { BREVO_API_KEY: "xkeysib-secret-key", MAIL_FROM: "Wortschatz <no-reply@example.com>" };
const LINK = "https://app.example.com/reset-password?token=abc123";
const noTransport: TransportFactory = () => {
  throw new Error("SMTP transport must not be created in brevo mode");
};

function fakeFetch(response: { ok: boolean; status: number; body?: string } = { ok: true, status: 201 }) {
  const calls: { url: string; init: Parameters<FetchLike>[1] }[] = [];
  const fn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return { ok: response.ok, status: response.status, text: async () => response.body ?? "" };
  };
  return { fn, calls };
}

afterEach(() => {
  vi.restoreAllMocks();
  setMailer(fakeMailer);
});

describe("brevo mode selection", () => {
  it.each([
    ["BREVO_API_KEY + MAIL_FROM", { ...BREVO_ENV }, "brevo"],
    ["Brevo wins over SMTP", { ...BREVO_ENV, SMTP_HOST: "smtp.example.com" }, "brevo"],
    ["Brevo in production", { ...BREVO_ENV, NODE_ENV: "production" }, "brevo"],
    ["BREVO_API_KEY without MAIL_FROM", { BREVO_API_KEY: "k" }, "console"],
    ["BREVO_API_KEY without MAIL_FROM in production", { BREVO_API_KEY: "k", NODE_ENV: "production" }, "unavailable"],
    ["whitespace-only BREVO_API_KEY", { BREVO_API_KEY: "  ", MAIL_FROM: "a@example.com" }, "console"],
  ] as const)("%s → %s", (_label, env, mode) => {
    expect(mailerModeFromEnv(env)).toBe(mode);
  });

  it("only brevo and smtp count as real email delivery", () => {
    expect(deliversEmail("brevo")).toBe(true);
    expect(deliversEmail("smtp")).toBe(true);
    expect(deliversEmail("console")).toBe(false);
    expect(deliversEmail("unavailable")).toBe(false);
  });
});

describe("parseSender", () => {
  it.each([
    ["Wortschatz <no-reply@example.com>", { email: "no-reply@example.com", name: "Wortschatz" }],
    ['"My App" <a@example.com>', { email: "a@example.com", name: "My App" }],
    ["a@example.com", { email: "a@example.com" }],
    ["  a@example.com  ", { email: "a@example.com" }],
    ["<a@example.com>", { email: "a@example.com" }],
  ])("%s", (from, expected) => {
    expect(parseSender(from)).toEqual(expected);
  });
});

describe("createMailerFromEnv: brevo", () => {
  it("POSTs the reset mail to Brevo's API with the key in the api-key header", async () => {
    const f = fakeFetch();
    const mailer = createMailerFromEnv({ ...BREVO_ENV }, noTransport, f.fn);
    expect(mailer.mode).toBe("brevo");

    await mailer.sendPasswordReset({ to: "anna@example.com", username: "anna", link: LINK });

    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0];
    expect(url).toBe(BREVO_SEND_URL);
    expect(init.method).toBe("POST");
    expect(init.headers["api-key"]).toBe("xkeysib-secret-key");
    expect(init.headers["content-type"]).toBe("application/json");
    const body = JSON.parse(init.body);
    expect(body.sender).toEqual({ email: "no-reply@example.com", name: "Wortschatz" });
    expect(body.to).toEqual([{ email: "anna@example.com" }]);
    expect(body.subject).toBe("Reset your Wortschatz password");
    expect(body.textContent).toContain(LINK);
    expect(body.htmlContent).toContain(LINK.replace(/&/g, "&amp;"));
    expect(init.body).not.toContain("xkeysib-secret-key");
  });

  it("sends nothing and warns (without the link) for an account without an email", async () => {
    const f = fakeFetch();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await createMailerFromEnv({ ...BREVO_ENV }, noTransport, f.fn).sendPasswordReset({
      to: null,
      username: "old",
      link: LINK,
    });
    expect(f.calls).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).not.toContain("abc123");
  });

  it("rejects with Brevo's status and message when the API refuses, without the API key", async () => {
    const f = fakeFetch({ ok: false, status: 400, body: '{"code":"invalid_parameter","message":"sender not valid"}' });
    const mailer = createMailerFromEnv({ ...BREVO_ENV }, noTransport, f.fn);
    const err = await mailer.sendPasswordReset({ to: "a@example.com", username: "a", link: LINK }).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain("400");
    expect(err.message).toContain("sender not valid");
    expect(err.message).not.toContain("xkeysib-secret-key");
  });

  it("propagates network errors", async () => {
    const failing: FetchLike = async () => {
      throw new Error("getaddrinfo ENOTFOUND api.brevo.com");
    };
    const mailer = createMailerFromEnv({ ...BREVO_ENV }, noTransport, failing);
    await expect(mailer.sendPasswordReset({ to: "a@example.com", username: "a", link: LINK })).rejects.toThrow(
      "ENOTFOUND",
    );
  });
});

describe("describeMailerConfig: brevo", () => {
  it("names Brevo and the sender, never the API key", () => {
    const lines = describeMailerConfig({ ...BREVO_ENV, NODE_ENV: "production", APP_URL: "https://x.example" });
    expect(lines).toEqual(["Mail: Brevo HTTPS API, from Wortschatz <no-reply@example.com>."]);
    expect(lines.join("\n")).not.toContain("xkeysib");
  });

  it("warns when BREVO_API_KEY is set without MAIL_FROM", () => {
    const lines = describeMailerConfig({ BREVO_API_KEY: "xkeysib-secret-key" });
    expect(lines[0]).toBe("WARNING: BREVO_API_KEY is set but MAIL_FROM is empty; not using Brevo.");
    expect(lines.join("\n")).not.toContain("xkeysib-secret-key");
  });

  it("does not warn about partial SMTP setup when Brevo is used", () => {
    const lines = describeMailerConfig({ ...BREVO_ENV });
    expect(lines.some((l) => l.includes("SMTP is only partly configured"))).toBe(false);
  });
});
