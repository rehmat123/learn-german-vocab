import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useSignedIn } from "../auth";
import { Field, FormMessage } from "../components/FormBits";

export default function Register() {
  const navigate = useNavigate();
  const signedIn = useSignedIn();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { user } = await api.register({ username, email, password });
      signedIn(user);
      navigate("/", { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 md:mx-auto md:max-w-md md:pt-8">
      <h1 className="pt-2 text-[2rem] leading-tight font-bold tracking-tight">Create an account</h1>
      <p className="rounded-md bg-brand-soft px-4 py-3 text-sm">
        The first account created on this server takes over the progress that is already here (your words, reviews
        and streak from before accounts existed). Everyone after that starts fresh.
      </p>

      <Field label="Username" hint="3–32 characters: letters, digits, dot, underscore or dash.">
        <input
          className="field"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          minLength={3}
          maxLength={32}
          required
        />
      </Field>
      <Field label="Email" hint="Used only to reset your password.">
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
      <Field label="Password" hint="At least 8 characters.">
        <input
          className="field"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
        />
      </Field>

      <FormMessage error={error} />

      <button type="submit" disabled={busy} className="btn-primary">
        {busy ? "Creating…" : "Create account"}
      </button>

      <p className="pt-2 text-center text-sm">
        Already have an account?{" "}
        <Link to="/login" className="font-medium text-brand underline underline-offset-4">
          Log in
        </Link>
      </p>
    </form>
  );
}
