import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Field, FormMessage } from "../components/FormBits";

export default function ForgotPassword() {
  const [login, setLogin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.requestReset(login);
      setSent(true);
    } catch (err) {
      // e.g. 503 "not available on this server" or 429: show the server's message.
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 md:mx-auto md:max-w-md md:pt-8">
      <h1 className="pt-2 text-[2rem] leading-tight font-bold tracking-tight">Forgot password</h1>

      {sent ? (
        <FormMessage success="If an account with an email exists, we sent a reset link. Check your inbox (and spam)." />
      ) : (
        <>
          <p className="text-ink-soft">Enter your username or email. We'll email you a link to choose a new password.</p>
          <Field label="Username or email">
            <input
              className="field"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </Field>
          <FormMessage error={error} />
          <button type="submit" disabled={busy} className="btn-primary">
            {busy ? "Sending…" : "Send reset link"}
          </button>
        </>
      )}

      <p className="pt-2 text-center text-sm">
        <Link to="/login" className="font-medium text-brand underline underline-offset-4">
          Back to log in
        </Link>
      </p>
    </form>
  );
}
