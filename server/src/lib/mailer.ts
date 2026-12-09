import nodemailer from "nodemailer";

type Env = Record<string, string | undefined>;

/** brevo and smtp deliver real email; console prints links (dev only); unavailable disables reset. */
export type MailerMode = "brevo" | "smtp" | "console" | "unavailable";

/** True for modes that send real email (so an account needs an email address to get a link). */
export function deliversEmail(mode: MailerMode): boolean {
  return mode === "brevo" || mode === "smtp";
}

export interface PasswordResetMessage {
  /** Recipient; null for older accounts without an email. */
  to: string | null;
  username: string;
  link: string;
}

export interface Mailer {
  readonly mode: MailerMode;
  sendPasswordReset(msg: PasswordResetMessage): Promise<void>;
}

export interface SmtpOptions {
  host: string;
  port: number;
  secure: boolean;
  auth?: { user: string; pass: string };
}

export interface OutgoingMail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Builds the SMTP transport. Injectable so tests can pass nodemailer's jsonTransport and never touch the network. */
export type TransportFactory = (options: SmtpOptions) => { sendMail(mail: OutgoingMail): Promise<unknown> };

const defaultTransportFactory: TransportFactory = (options) => nodemailer.createTransport(options);

export const DEFAULT_APP_URL = "http://localhost:5173";
const DEFAULT_SMTP_PORT = 587;
const RESET_SUBJECT = "Reset your Wortschatz password";

const filled = (v: string | undefined) => (v ?? "").trim();

/** SMTP counts as configured only when both SMTP_HOST and MAIL_FROM are non-empty. */
function smtpConfigured(env: Env): boolean {
  return filled(env.SMTP_HOST) !== "" && filled(env.MAIL_FROM) !== "";
}

/** The Brevo HTTPS API counts as configured when both BREVO_API_KEY and MAIL_FROM are non-empty. */
function brevoConfigured(env: Env): boolean {
  return filled(env.BREVO_API_KEY) !== "" && filled(env.MAIL_FROM) !== "";
}

/**
 * brevo (HTTPS API) when configured, else smtp when configured; otherwise the console fallback, but only
 * outside production (NODE_ENV !== "production"); otherwise unavailable (password reset by email is disabled).
 * Brevo's API goes over port 443, so it works on hosts and networks that block SMTP ports (e.g. Render free).
 */
export function mailerModeFromEnv(env: Env = process.env): MailerMode {
  if (brevoConfigured(env)) return "brevo";
  if (smtpConfigured(env)) return "smtp";
  return env.NODE_ENV === "production" ? "unavailable" : "console";
}

function smtpOptions(env: Env): SmtpOptions {
  const port = Number(filled(env.SMTP_PORT)) || DEFAULT_SMTP_PORT;
  const user = filled(env.SMTP_USER);
  return {
    host: filled(env.SMTP_HOST),
    port,
    secure: filled(env.SMTP_SECURE) === "true",
    auth: user ? { user, pass: env.SMTP_PASS ?? "" } : undefined,
  };
}

/** Base URL of the web app for links in emails, without a trailing slash. */
export function appUrl(env: Env = process.env): string {
  return (filled(env.APP_URL) || DEFAULT_APP_URL).replace(/\/+$/, "");
}

export function passwordResetLink(token: string, env: Env = process.env): string {
  return `${appUrl(env)}/reset-password?token=${encodeURIComponent(token)}`;
}

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);
}

export function passwordResetMail(from: string, to: string, username: string, link: string): OutgoingMail {
  const text = [
    `Hello ${username},`,
    "",
    "Someone (hopefully you) asked to reset your Wortschatz password. Open this link to choose a new one:",
    "",
    link,
    "",
    "The link is valid for 30 minutes and works once.",
    "If this wasn't you, ignore this email. Your password stays the same.",
  ].join("\n");
  const html = [
    `<p>Hello ${escapeHtml(username)},</p>`,
    "<p>Someone (hopefully you) asked to reset your Wortschatz password. Open this link to choose a new one:</p>",
    `<p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
    "<p>The link is valid for 30 minutes and works once.</p>",
    "<p>If this wasn't you, ignore this email. Your password stays the same.</p>",
  ].join("\n");
  return { from, to, subject: RESET_SUBJECT, text, html };
}

/** Minimal fetch signature, injectable so tests never call Brevo. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export const BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email";

/** Splits `Name <a@b.c>` or `a@b.c` into Brevo's sender shape. */
export function parseSender(from: string): { email: string; name?: string } {
  const m = /^\s*(.*?)\s*<\s*([^<>\s]+)\s*>\s*$/.exec(from);
  if (!m) return { email: from.trim() };
  const name = m[1].replace(/^"|"$/g, "").trim();
  return name ? { email: m[2], name } : { email: m[2] };
}

async function sendViaBrevo(fetchFn: FetchLike, apiKey: string, mail: OutgoingMail): Promise<void> {
  const res = await fetchFn(BREVO_SEND_URL, {
    method: "POST",
    headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: parseSender(mail.from),
      to: [{ email: mail.to }],
      subject: mail.subject,
      textContent: mail.text,
      htmlContent: mail.html,
    }),
  });
  if (!res.ok) {
    // Brevo's error body describes the problem (e.g. unverified sender); it never contains the API key.
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`Brevo API answered ${res.status}${detail ? `: ${detail}` : ""}`);
  }
}

/**
 * Picks the mailer for the environment (see mailerModeFromEnv). Never logs SMTP credentials.
 * Only the console mode ever prints a reset link, and it cannot be active when NODE_ENV=production.
 */
export function createMailerFromEnv(
  env: Env = process.env,
  createTransport: TransportFactory = defaultTransportFactory,
  fetchFn: FetchLike = (url, init) => fetch(url, init),
): Mailer {
  const mode = mailerModeFromEnv(env);

  if (mode === "brevo") {
    const from = filled(env.MAIL_FROM);
    const apiKey = filled(env.BREVO_API_KEY);
    return {
      mode,
      async sendPasswordReset({ to, username, link }) {
        if (!to) {
          console.warn(`Password reset requested for user "${username}" without an email; nothing sent`);
          return;
        }
        await sendViaBrevo(fetchFn, apiKey, passwordResetMail(from, to, username, link));
      },
    };
  }

  if (mode === "smtp") {
    const from = filled(env.MAIL_FROM);
    const transport = createTransport(smtpOptions(env));
    return {
      mode,
      async sendPasswordReset({ to, username, link }) {
        if (!to) {
          // Defence in depth: the route does not create a token for accounts without an email in smtp mode.
          console.warn(`Password reset requested for user "${username}" without an email; nothing sent`);
          return;
        }
        await transport.sendMail(passwordResetMail(from, to, username, link));
      },
    };
  }

  if (mode === "console") {
    return {
      mode,
      async sendPasswordReset({ to, username, link }) {
        console.log(
          [
            "",
            "==================== PASSWORD RESET (DEV ONLY, SMTP not configured) ====================",
            `User:  ${username}${to ? ` <${to}>` : " (no email)"}`,
            `Link:  ${link}`,
            "========================================================================================",
            "",
          ].join("\n"),
        );
      },
    };
  }

  return {
    mode,
    async sendPasswordReset() {
      // The route answers 503 before it gets here; never print a link in this mode.
      throw new Error("Password reset by email is not available on this server");
    },
  };
}

/**
 * Startup log lines describing the mail setup. Pure (no side effects), so it can be unit tested.
 * Lines that start with "WARNING:" should be logged as warnings. Never includes SMTP_USER or SMTP_PASS.
 */
export function describeMailerConfig(env: Env = process.env): string[] {
  const lines: string[] = [];
  const mode = mailerModeFromEnv(env);
  const production = env.NODE_ENV === "production";

  if (filled(env.BREVO_API_KEY) !== "" && filled(env.MAIL_FROM) === "") {
    lines.push("WARNING: BREVO_API_KEY is set but MAIL_FROM is empty; not using Brevo.");
  }
  const partial =
    mode !== "brevo" && !smtpConfigured(env) && (filled(env.SMTP_HOST) !== "" || filled(env.MAIL_FROM) !== "");
  if (partial) {
    lines.push("WARNING: SMTP is only partly configured (both SMTP_HOST and MAIL_FROM are needed); not using SMTP.");
  }

  if (mode === "brevo") {
    lines.push(`Mail: Brevo HTTPS API, from ${filled(env.MAIL_FROM)}.`);
  } else if (mode === "smtp") {
    const { host, port, secure } = smtpOptions(env);
    lines.push(`Mail: SMTP via ${host}:${port}${secure ? " (TLS)" : ""}, from ${filled(env.MAIL_FROM)}.`);
  } else if (mode === "console") {
    lines.push("Mail: console (DEV ONLY). Password reset links are printed to this log. Set NODE_ENV=production to disable.");
  } else {
    lines.push("WARNING: SMTP not configured and NODE_ENV=production; password reset is disabled.");
  }

  if (production && filled(env.APP_URL) === "") {
    lines.push(`WARNING: APP_URL is not set; password reset links will point to ${DEFAULT_APP_URL}.`);
  }
  return lines;
}

let current: Mailer | undefined;

/** The process-wide mailer, created on first use (after dotenv has loaded). */
export function getMailer(): Mailer {
  return (current ??= createMailerFromEnv());
}

/** Replaces the mailer (tests). Pass undefined to go back to the environment's mailer on next use. */
export function setMailer(mailer: Mailer | undefined) {
  current = mailer;
}
