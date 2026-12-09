import type { ReactNode } from "react";
import Icon from "./Icon";

/** A labelled form control. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-sm text-ink-soft">{hint}</span>}
    </label>
  );
}

/** Error or success line under a form; announced to screen readers. */
export function FormMessage({ error, success }: { error?: string | null; success?: string | null }) {
  return (
    <div aria-live="polite">
      {error && <p className="rounded-md border border-wrong/40 bg-paper px-4 py-3 font-medium text-wrong">{error}</p>}
      {success && !error && (
        <p className="flex items-center gap-2 rounded-md border border-correct/40 bg-paper px-4 py-3 font-medium text-correct">
          <Icon name="check" size={20} />
          {success}
        </p>
      )}
    </div>
  );
}
