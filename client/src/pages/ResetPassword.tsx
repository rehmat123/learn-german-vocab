import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useSignedIn } from "../auth";
import { Field, FormMessage } from "../components/FormBits";

export default function ResetPassword() {
  const navigate = useNavigate();
  const location = useLocation();
  const signedIn = useSignedIn();
  // Read once in a lazy initialiser: StrictMode re-runs effects, and by then the token is gone from the URL.
  const [token] = useState(() => new URLSearchParams(location.search).get("token"));
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Take the token out of the address bar and history, through the router so its location stays in sync.
  useEffect(() => {
    if (new URLSearchParams(location.search).has("token")) navigate("/reset-password", { replace: true });
  }, [location.search, navigate]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    setError(null);
    setBusy(true);
    try {
      const { user } = await api.confirmReset({ token, newPassword: password });
      signedIn(user);
      navigate("/", { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 md:mx-auto md:max-w-md md:pt-8">
      {/* Don't send the page address (which held the token) to any other site. React hoists this into <head>. */}
      <meta name="referrer" content="no-referrer" />
      <h1 className="pt-2 text-[2rem] leading-tight font-bold tracking-tight">Choose a new password</h1>

      {token ? (
        <>
          <Field label="New password" hint="At least 8 characters. You'll be logged out on your other devices.">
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
            {busy ? "Saving…" : "Save new password"}
          </button>
        </>
      ) : (
        <FormMessage error="This reset link is incomplete. Open the link from the email again, or request a new one." />
      )}

      <div className="flex justify-between pt-2 text-sm">
        <Link to="/forgot-password" className="font-medium text-brand underline underline-offset-4">
          Request a new link
        </Link>
        <Link to="/login" className="font-medium text-brand underline underline-offset-4">
          Back to log in
        </Link>
      </div>
    </form>
  );
}
