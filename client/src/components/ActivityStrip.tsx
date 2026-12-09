import { useState } from "react";
import type { Stats } from "../api";

type Day = Stats["history"][number];

// Single-hue sequential ramp; zero activity sits on a neutral gray.
const LEVELS = ["bg-seq-0", "bg-seq-1", "bg-seq-2", "bg-seq-3"];

function level(d: Day, max: number) {
  const n = d.reviews + d.learned;
  if (n === 0) return 0;
  if (max <= 3) return Math.min(3, n);
  return Math.min(3, Math.ceil((n / max) * 3));
}

function label(d: Day) {
  const date = new Date(d.date + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  return `${date}: ${d.reviews} review${d.reviews === 1 ? "" : "s"}, ${d.learned} new word${d.learned === 1 ? "" : "s"}`;
}

/** Last 30 days of practice. Tap (or hover) a day for details. */
export default function ActivityStrip({ history }: { history: Day[] }) {
  const max = Math.max(1, ...history.map((d) => d.reviews + d.learned));
  const [selected, setSelected] = useState<Day | null>(null);
  const shown = selected ?? history[history.length - 1];

  return (
    <section className="panel p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-semibold">Your last 30 days</h2>
        <span className="flex shrink-0 items-center gap-1 text-xs text-ink-soft" aria-hidden>
          Less
          {LEVELS.map((c) => (
            <span key={c} className={`inline-block h-2.5 w-2.5 rounded-full ${c}`} />
          ))}
          More
        </span>
      </div>

      <div className="mt-3 grid grid-cols-[repeat(30,minmax(0,1fr))] items-end gap-[3px]" onMouseLeave={() => setSelected(null)}>
        {history.map((d) => (
          <button
            key={d.date}
            type="button"
            aria-label={label(d)}
            title={label(d)}
            onMouseEnter={() => setSelected(d)}
            onFocus={() => setSelected(d)}
            onClick={() => setSelected(d)}
            className={`h-6 rounded-full ${LEVELS[level(d, max)]} ${
              shown?.date === d.date ? "outline-2 outline-offset-2 outline-ink" : ""
            }`}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-ink-soft" aria-hidden>
        <span>30 days ago</span>
        <span>Today</span>
      </div>

      <p className="mt-2 border-t border-rule pt-2 text-sm" aria-live="polite">
        {shown ? label(shown) : ""}
      </p>

      <table className="sr-only">
        <caption>Reviews and new words per day</caption>
        <thead>
          <tr>
            <th>Date</th>
            <th>Reviews</th>
            <th>New words</th>
          </tr>
        </thead>
        <tbody>
          {history.map((d) => (
            <tr key={d.date}>
              <td>{d.date}</td>
              <td>{d.reviews}</td>
              <td>{d.learned}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
