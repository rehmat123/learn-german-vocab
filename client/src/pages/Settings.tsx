import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { useMe } from "../auth";
import { speak, speechSupported } from "../speech";
import Icon from "../components/Icon";
import { Field, FormMessage } from "../components/FormBits";

const OPTIONS = [3, 5, 10, 15, 20];

type FormState = { error: string | null; success: string | null; busy: boolean };
const idle: FormState = { error: null, success: null, busy: false };

/** Set or change the email. Needs the current password, so someone holding an open session can't take over resets. */
function EmailForm({ hasEmail, onDone }: { hasEmail: boolean; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [state, setState] = useState<FormState>(idle);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setState({ ...idle, busy: true });
    try {
      const user = await api.updateEmail({ email, currentPassword });
      queryClient.setQueryData(["me"], user);
      setEmail("");
      setCurrentPassword("");
      setState(idle);
      onDone();
    } catch (err) {
      setState({ ...idle, error: (err as Error).message });
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={hasEmail ? "New email" : "Email"}>
        <input
          className="field"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
      </Field>
      <Field label="Current password">
        <input
          className="field"
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </Field>
      <FormMessage error={state.error} />
      <button type="submit" disabled={state.busy} className="btn-primary">
        {state.busy ? "Saving…" : "Save email"}
      </button>
    </form>
  );
}

/** Change the password. The server ends all other sessions and gives this device a fresh one. */
function PasswordForm({ onDone }: { onDone: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [state, setState] = useState<FormState>(idle);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setState({ ...idle, busy: true });
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setState(idle);
      onDone();
    } catch (err) {
      setState({ ...idle, error: (err as Error).message });
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Current password">
        <input
          className="field"
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </Field>
      <Field label="New password" hint="At least 8 characters. You'll be logged out on your other devices.">
        <input
          className="field"
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
        />
      </Field>
      <FormMessage error={state.error} />
      <button type="submit" disabled={state.busy} className="btn-primary">
        {state.busy ? "Saving…" : "Change password"}
      </button>
    </form>
  );
}

function AccountPanel() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useMe();
  const [open, setOpen] = useState<"email" | "password" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const toggle = (which: "email" | "password") => {
    setNotice(null);
    setOpen((o) => (o === which ? null : which));
  };

  async function logout() {
    try {
      await api.logout();
    } catch {
      // Server unreachable: still leave the app locally; the session expires on its own.
    }
    queryClient.clear();
    navigate("/login", { replace: true });
  }

  const user = me.data;
  if (!user) return null;

  return (
    <section className="panel space-y-3 p-5" aria-labelledby="account">
      <h2 id="account" className="text-lg font-semibold">
        Account
      </h2>
      <dl className="space-y-1">
        <div className="flex gap-2">
          <dt className="text-ink-soft">Username</dt>
          <dd className="min-w-0 font-medium break-words">{user.username}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-soft">Email</dt>
          <dd className="min-w-0 font-medium break-words">{user.email ?? "none"}</dd>
        </div>
      </dl>

      {user.email === null ? (
        <>
          <p className="rounded-md bg-sun-soft px-4 py-3 text-sm">Add an email so you can reset your password.</p>
          <EmailForm hasEmail={false} onDone={() => setNotice("Email saved")} />
        </>
      ) : (
        <>
          <button type="button" onClick={() => toggle("email")} aria-expanded={open === "email"} className="btn-quiet w-full">
            Change email
          </button>
          {open === "email" && (
            <EmailForm
              hasEmail
              onDone={() => {
                setOpen(null);
                setNotice("Email saved");
              }}
            />
          )}
        </>
      )}

      <button type="button" onClick={() => toggle("password")} aria-expanded={open === "password"} className="btn-quiet w-full">
        Change password
      </button>
      {open === "password" && (
        <PasswordForm
          onDone={() => {
            setOpen(null);
            setNotice("Password changed. Your other devices are logged out.");
          }}
        />
      )}

      <FormMessage success={notice} />

      <button type="button" onClick={logout} className="btn-quiet w-full text-wrong">
        Log out
      </button>
    </section>
  );
}

export default function Settings() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: ["settings"], queryFn: api.settings });
  const [perDay, setPerDay] = useState(5);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  useEffect(() => {
    if (settings.data) setPerDay(settings.data.newWordsPerDay);
  }, [settings.data]);

  async function choose(n: number) {
    const previous = perDay;
    setPerDay(n);
    setStatus("saving");
    try {
      await api.saveSettings({ newWordsPerDay: n });
      await queryClient.invalidateQueries({ queryKey: ["stats"] });
      setStatus("saved");
    } catch {
      setPerDay(previous);
      setStatus("error");
    }
  }

  return (
    <div className="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
      <h1 className="pt-2 text-[2rem] leading-tight font-bold tracking-tight lg:col-span-2">Settings</h1>

      {/* learning settings: left column on desktop, Account on the right */}
      <div className="space-y-6">
        <section className="panel space-y-3 p-5" aria-labelledby="per-day">
          <h2 id="per-day" className="text-lg font-semibold">
            New words per day
          </h2>
          <p className="text-ink-soft">
            Fewer new words keeps your daily reviews short. Each new word comes back about 5–6 times over the next month.
          </p>
          <div className="flex gap-2" role="group" aria-labelledby="per-day">
            {OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={perDay === n}
                onClick={() => choose(n)}
                className={`flex-1 rounded-lg border py-3 font-semibold tabular-nums ${
                  perDay === n ? "border-brand bg-brand text-white" : "border-rule bg-paper active:bg-ground"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          <p className="min-h-6 text-sm" aria-live="polite">
            {status === "saving" && <span className="text-ink-soft">Saving…</span>}
            {status === "saved" && (
              <span className="inline-flex items-center gap-1 text-correct">
                <Icon name="check" size={16} /> Saved
              </span>
            )}
            {status === "error" && <span className="text-wrong">Couldn't save. Check the server is running and try again.</span>}
          </p>
        </section>

        <section className="panel space-y-3 p-5" aria-labelledby="audio">
          <h2 id="audio" className="text-lg font-semibold">
            Pronunciation
          </h2>
          {speechSupported ? (
            <>
              <p className="text-ink-soft">Audio uses your device's built-in German voice.</p>
              <button
                type="button"
                onClick={() => speak("Guten Tag! Ich lerne jeden Tag neue Wörter.")}
                className="inline-flex items-center gap-2 rounded-[10px] bg-brand-soft px-4 py-2.5 font-medium text-brand active:bg-brand-mid"
              >
                <Icon name="speaker" size={20} /> Play a sample
              </button>
              <p className="text-sm text-ink-soft">
                No sound, or the wrong accent? Install a German voice in your phone's or computer's text-to-speech settings.
              </p>
            </>
          ) : (
            <p className="text-ink-soft">This browser can't read words aloud. Try Chrome, Edge or Safari.</p>
          )}
        </section>
      </div>

      <AccountPanel />
    </div>
  );
}
