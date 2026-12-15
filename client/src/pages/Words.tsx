import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, type Word } from "../api";
import WordText from "../components/WordText";

const TABS = [
  { key: "learned", label: "Learned" },
  { key: "new", label: "To learn" },
  { key: "all", label: "All" },
];

const EDGE = { der: "border-l-der", die: "border-l-die", das: "border-l-das" } as const;

function nextReview(w: Word) {
  if (!w.progress) return null;
  const days = Math.round((new Date(w.progress.dueAt).getTime() - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return "due now";
  if (days === 1) return "review tomorrow";
  return `review in ${days} days`;
}

function accuracy(w: Word) {
  const p = w.progress;
  if (!p || p.correctCount + p.wrongCount === 0) return null;
  return Math.round((p.correctCount / (p.correctCount + p.wrongCount)) * 100);
}

export default function Words() {
  const [status, setStatus] = useState("learned");
  const [q, setQ] = useState("");
  const [topic, setTopic] = useState("");
  const words = useQuery({ queryKey: ["words", status, q, topic], queryFn: () => api.words({ status, q, topic }) });
  const topics = useQuery({ queryKey: ["topics"], queryFn: api.topics });

  return (
    <div className="space-y-4">
      <h1 className="pt-2 text-[2rem] leading-tight font-bold tracking-tight">My words</h1>

      {/* tabs and search share one row from tablet up */}
      <div className="space-y-4 md:flex md:items-center md:gap-3 md:space-y-0">
        <div className="flex rounded-[10px] border border-rule bg-ground p-1 md:w-80 md:shrink-0" role="group" aria-label="Show">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={status === t.key}
              onClick={() => setStatus(t.key)}
              className={`flex-1 rounded-md py-2 text-sm ${status === t.key ? "bg-brand font-semibold text-white" : "text-ink-soft"}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2 md:flex-1">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search German or English"
            aria-label="Search words"
            className="field min-w-0 flex-1"
          />
          <select value={topic} onChange={(e) => setTopic(e.target.value)} className="field w-auto max-w-[40%] text-sm" aria-label="Filter by topic">
            <option value="">All topics</option>
            {topics.data?.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      {words.isLoading && <p className="text-ink-soft">Loading…</p>}
      {words.isError && <p className="text-wrong">Couldn't load your words ({(words.error as Error).message}).</p>}
      {words.data?.length === 0 && (
        <div className="space-y-3 py-8 text-center">
          <p className="text-ink-soft">
            {q || topic
              ? "No words match. Try another search or topic."
              : status === "learned"
                ? "You haven't learned any words yet. Your first session adds them here."
                : "No words in this list."}
          </p>
          {status === "learned" && !q && !topic && (
            <Link to="/session" className="btn-quiet inline-block">
              Start today's session
            </Link>
          )}
        </div>
      )}

      {!!words.data?.length && <p className="text-sm text-ink-soft">{words.data.length === 1 ? "1 word" : `${words.data.length} words`}</p>}
      <ul className="space-y-1.5 md:grid md:grid-cols-2 md:gap-2 md:space-y-0 lg:grid-cols-3">
        {words.data?.map((w) => {
          const acc = accuracy(w);
          return (
            <li key={w.id}>
              <Link
                to={`/words/${w.id}/edit`}
                className={`flex h-full items-center gap-3 rounded-md border border-rule border-l-4 bg-paper p-2.5 hover:bg-ground active:bg-ground ${
                  w.article ? EDGE[w.article] : "border-l-rule"
                }`}
              >
                {w.imageUrl ? (
                  <img src={w.imageUrl} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded object-cover" />
                ) : (
                  <div className="h-12 w-12 shrink-0 rounded bg-seq-0" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    <WordText german={w.german} article={w.article} />
                  </p>
                  <p className="truncate text-sm text-ink-soft">{w.english}</p>
                </div>
                <div className="shrink-0 text-right text-xs text-ink-soft">
                  {nextReview(w) && <p>{nextReview(w)}</p>}
                  {acc !== null && <p>{acc}% correct</p>}
                  {!w.progress && <p>{w.topic}</p>}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
