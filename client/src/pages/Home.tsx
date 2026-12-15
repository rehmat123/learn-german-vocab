import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { useMe } from "../auth";
import ActivityStrip from "../components/ActivityStrip";
import Icon from "../components/Icon";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Today as YYYY-MM-DD in local time, to match the activity history. */
function localDate() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const TONES = {
  flame: "bg-flame-soft text-flame",
  brand: "bg-brand-soft text-brand",
  sun: "bg-sun-soft text-ink",
} as const;

function Stat({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone: keyof typeof TONES }) {
  return (
    <div className={`rounded-xl px-3.5 py-3 ${TONES[tone]}`}>
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="text-[1.625rem] leading-tight font-bold tabular-nums">
        {value}
        {hint && <span className="ml-1 text-sm font-normal text-ink-soft">{hint}</span>}
      </dd>
    </div>
  );
}

export default function Home() {
  const { data: s, isLoading, isError, error, refetch } = useQuery({ queryKey: ["stats"], queryFn: api.stats });
  const me = useMe();

  if (isLoading) return <p className="pt-20 text-center text-ink-soft">Loading…</p>;
  if (isError || !s) {
    return (
      <div className="space-y-4 pt-20 text-center md:mx-auto md:max-w-md">
        <p>
          Can't reach the server ({(error as Error)?.message}).
          <br />
          <span className="text-ink-soft">Check that it's running, then try again.</span>
        </p>
        <button className="btn-primary" onClick={() => refetch()}>
          Try again
        </button>
      </div>
    );
  }

  const hasWork = s.dueNow > 0 || s.newRemaining > 0;
  const allLearned = s.learned >= s.totalWords;
  // Cards peeking out above the top one: a bigger pile looks bigger.
  const behind = hasWork ? Math.min(2, s.dueNow + s.newRemaining - 1) : 0;
  const last = s.history[s.history.length - 1];
  const today = last && last.date === localDate() ? last : null;

  return (
    <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-x-10 lg:space-y-0">
      <div className="space-y-6">
        <header className="pt-2">
          <h1 className="text-[2rem] leading-tight font-bold tracking-tight">Hallo!</h1>
          <p className="text-ink-soft">
            {new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
          </p>
        </header>

        {me.data && me.data.email === null && (
          <p className="rounded-md bg-sun-soft px-4 py-3 text-sm">
            Add an email so you can reset your password if you forget it.{" "}
            <Link to="/settings" className="font-medium underline underline-offset-4">
              Add it in Settings
            </Link>
          </p>
        )}

        {hasWork ? (
          <section aria-label="Today's session" className="relative" style={{ paddingTop: behind * 6 }}>
            {/* the pile: same width as the top card, each one peeking out a little higher and narrower */}
            {behind >= 2 && <div aria-hidden className="absolute inset-x-5 top-0 h-12 rounded-2xl bg-brand-soft" />}
            {behind >= 1 && <div aria-hidden className="absolute inset-x-2.5 h-12 rounded-2xl bg-brand-mid" style={{ top: (behind - 1) * 6 }} />}

            <div className="relative space-y-5 rounded-2xl bg-brand p-5 text-white [&_:focus-visible]:outline-white">
              <div>
                <p className="text-[1.75rem] leading-tight font-semibold">
                  {s.dueNow > 0 && plural(s.dueNow, "review", "reviews")}
                  {s.dueNow > 0 && s.newRemaining > 0 && <br />}
                  {s.newRemaining > 0 && plural(s.newRemaining, "new word", "new words")}
                </p>
                <p className="pt-1.5 text-white/80">
                  {s.dueNow > 0 ? "Reviews first, then the new words with pictures." : "Look at each picture, then a quick check."}
                </p>
              </div>
              <Link to="/session" className="btn-primary">
                Start session
              </Link>
            </div>
          </section>
        ) : (
          <section aria-label="Today's session" className="flex gap-4 rounded-2xl bg-brand p-5 text-white [&_:focus-visible]:outline-white">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-signal text-ink">
              <Icon name="check" size={22} />
            </span>
            <div className="min-w-0 space-y-1">
              <p className="text-xl leading-tight font-semibold">Done for today</p>
              {today && today.reviews + today.learned > 0 && (
                <p>
                  You did {plural(today.reviews, "review", "reviews")}
                  {today.learned > 0 && ` and learned ${plural(today.learned, "new word", "new words")}`}.
                </p>
              )}
              <p className="text-white/80">
                {s.dueToday > 0
                  ? `${plural(s.dueToday, "review comes", "reviews come")} due in the next 24 hours.`
                  : allLearned
                    ? "You've learned every word in your list. Add your own words to keep going."
                    : "Your next reviews and new words are ready tomorrow."}
              </p>
              <Link
                to={allLearned ? "/words/new" : "/words"}
                className="inline-block pt-2 font-medium underline decoration-signal decoration-2 underline-offset-4"
              >
                {allLearned ? "Add a word" : "Look through your words"}
              </Link>
            </div>
          </section>
        )}
      </div>

      {/* stats and activity: right column on desktop */}
      <div className="space-y-6">
        <dl className="grid grid-cols-3 gap-2.5">
          <Stat tone="flame" label="Streak" value={s.streak} hint={s.streak === 1 ? "day" : "days"} />
          <Stat tone="brand" label="Learned" value={s.learned} hint={`/ ${s.totalWords}`} />
          <Stat tone="sun" label="Accuracy" value={s.accuracy === null ? "–" : `${Math.round(s.accuracy * 100)}%`} />
        </dl>

        <ActivityStrip history={s.history} />
      </div>
    </div>
  );
}
