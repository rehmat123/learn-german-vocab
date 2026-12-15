import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useSignedIn } from "../auth";
import { Field, FormMessage } from "../components/FormBits";

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const signedIn = useSignedIn();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Back to the page that sent us here (RequireAuth puts it in router state), but never to another auth page.
  const from = (location.state as { from?: string } | null)?.from;
  const target = from && from.startsWith("/") && !from.startsWith("/login") ? from : "/";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { user } = await api.login({ username, password });
      signedIn(user);
      navigate(target, { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 md:mx-auto md:max-w-md md:pt-8">
      <h1 className="pt-2 text-[2rem] leading-tight font-bold tracking-tight">Log in</h1>

      <Field label="Username">
        <input
          className="field"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
      </Field>
      <Field label="Password">
        <input
          className="field"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </Field>

      <FormMessage error={error} />

      <button type="submit" disabled={busy} className="btn-primary">
        {busy ? "Logging in…" : "Log in"}
      </button>

      <div className="flex justify-between pt-2 text-sm">
        <Link to="/forgot-password" className="font-medium text-brand underline underline-offset-4">
          Forgot password?
        </Link>
        <Link to="/register" className="font-medium text-brand underline underline-offset-4">
          Create an account
        </Link>
      </div>
    </form>
  );
}
