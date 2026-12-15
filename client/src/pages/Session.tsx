import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type QuizQuestion, type ReviewMode, type Word } from "../api";
import QuizCard from "../components/QuizCard";
import WordCard from "../components/WordCard";
import ProgressBar from "../components/ProgressBar";
import Icon from "../components/Icon";
import WordText, { karte } from "../components/WordText";

type Phase = "loading" | "review" | "learn" | "check" | "summary" | "empty";
interface Item {
  key: number;
  q: QuizQuestion;
  mode: ReviewMode;
  /** a missed question asked again at the end of the round */
  again?: boolean;
}
interface Tally {
  correct: number;
  total: number;
}

let keySeq = 0;
const toItems = (qs: QuizQuestion[], mode: ReviewMode): Item[] => qs.map((q) => ({ key: ++keySeq, q, mode }));
const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);

export default function Session() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const today = useQuery({ queryKey: ["today"], queryFn: api.today, staleTime: Infinity, gcTime: 0 });

  const [phase, setPhase] = useState<Phase>("loading");
  const [queue, setQueue] = useState<Item[]>([]);
  const [pos, setPos] = useState(0);
  const [learnIdx, setLearnIdx] = useState(0);
  const [learned, setLearned] = useState<Word[]>([]);
  const [busy, setBusy] = useState(false);
  const reviewTally = useRef<Tally>({ correct: 0, total: 0 });
  const checkTally = useRef<Tally>({ correct: 0, total: 0 });
  const newWords = today.data?.newWords ?? [];

  // Initialise once the session data arrives.
  useEffect(() => {
    if (phase !== "loading" || !today.data) return;
    const { due, newWords } = today.data;
    if (due.length) {
      setQueue(toItems(due, "review"));
      setPos(0);
      setPhase("review");
    } else if (newWords.length) setPhase("learn");
    else setPhase("empty");
  }, [today.data, phase]);

  // Refresh home-screen stats when leaving a finished session.
  useEffect(() => {
    if (phase === "summary") queryClient.invalidateQueries({ queryKey: ["stats"] });
  }, [phase, queryClient]);

  async function startCheck(words: Word[]) {
    if (!words.length) return setPhase("summary");
    const qs = await api.quizNew(words.map((w) => w.id));
    setQueue(toItems(shuffle(qs), "practice"));
    setPos(0);
    setPhase("check");
  }

  function onQuizDone(correct: boolean) {
    const item = queue[pos];
    const tally = phase === "review" ? reviewTally.current : checkTally.current;
    // Only first attempts count towards the score.
    if (!item.again) {
      tally.total++;
      if (correct) tally.correct++;
    }

    // Missed words come back at the end of the round, with shuffled options.
    // Re-asked reviews use "retry" so they don't reschedule the word a second time.
    const retry: Item = {
      key: ++keySeq,
      q: { ...item.q, options: shuffle(item.q.options) },
      mode: item.mode === "practice" ? "practice" : "retry",
      again: true,
    };
    const next = correct ? queue : [...queue, retry];

    if (pos + 1 < next.length) {
      setQueue(next);
      setPos(pos + 1);
      window.scrollTo({ top: 0 });
      return;
    }
    if (phase === "review") setPhase(newWords.length ? "learn" : "summary");
    else setPhase("summary");
    window.scrollTo({ top: 0 });
  }

  async function gotIt() {
    const word = newWords[learnIdx];
    setBusy(true);
    try {
      await api.learn(word.id);
      const all = [...learned, word];
      setLearned(all);
      window.scrollTo({ top: 0 });
      if (learnIdx + 1 < newWords.length) setLearnIdx(learnIdx + 1);
      else await startCheck(all);
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <div className="mb-3 flex items-center gap-2">
      <button
        type="button"
        onClick={() => navigate("/")}
        className="-ml-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-soft hover:bg-ground active:bg-ground"
        aria-label="Leave session"
      >
        <Icon name="close" />
      </button>
      <h1 className="font-semibold">
        {phase === "review" && "Review"}
        {phase === "learn" && "New words"}
        {phase === "check" && "Quick check"}
      </h1>
    </div>
  );

  if (today.isError) {
    return (
      <div className="space-y-4 pt-16 text-center md:mx-auto md:max-w-md">
        <p>
          Couldn't load today's session ({(today.error as Error).message}).
          <br />
          <span className="text-ink-soft">Check that the server is running, then try again.</span>
        </p>
        <button className="btn-primary" onClick={() => today.refetch()}>
          Try again
        </button>
      </div>
    );
  }

  if (phase === "loading") return <p className="pt-20 text-center text-ink-soft">Loading today's words…</p>;

  if (phase === "empty") {
    return (
      <div className="space-y-4 pt-16 md:mx-auto md:max-w-xl lg:max-w-3xl">
        <h1 className="text-[2rem] leading-tight font-bold">Done for today</h1>
        <p className="text-ink-soft">No reviews are due and you've already learned today's new words. Your next session is ready tomorrow.</p>
        <Link to="/" className="btn-primary md:inline-block md:w-auto md:px-12">
          Back to today
        </Link>
      </div>
    );
  }

  if (phase === "review" || phase === "check") {
    const item = queue[pos];
    const firstRound = queue.filter((i) => !i.again).length;
    return (
      <div className="md:mx-auto md:max-w-xl lg:max-w-5xl">
        {header}
        <div className="mb-5">
          <ProgressBar
            value={Math.min(pos, firstRound)}
            max={firstRound}
            label={item.again ? "One more try at the ones you missed" : phase === "review" ? "Reviews" : "Today's new words"}
          />
        </div>
        <QuizCard key={item.key} question={item.q} mode={item.mode} onDone={onQuizDone} />
      </div>
    );
  }

  if (phase === "learn") {
    const word = newWords[learnIdx];
    return (
      <div className="md:mx-auto md:max-w-xl lg:max-w-5xl">
        {header}
        <div className="mb-5">
          <ProgressBar value={learnIdx} max={newWords.length} label="New words" />
        </div>
        <WordCard word={word} />
        <button type="button" onClick={gotIt} disabled={busy} className="btn-primary mt-5 lg:ml-auto lg:w-80">
          {learnIdx + 1 < newWords.length ? "Got it, next word" : "Got it, start the quick check"}
        </button>
      </div>
    );
  }

  // summary
  const r = reviewTally.current;
  const c = checkTally.current;
  return (
    <div className="space-y-6 pt-6 md:mx-auto md:max-w-xl lg:max-w-3xl">
      <h1 className="text-[2.5rem] leading-tight font-bold tracking-tight text-brand">Gut gemacht!</h1>

      {(r.total > 0 || c.total > 0) && <dl className="grid grid-cols-2 divide-x divide-rule border-y border-rule">
        {r.total > 0 && (
          <div className="py-3 pr-3">
            <dt className="text-sm text-ink-soft">Reviews right first time</dt>
            <dd className="text-2xl font-semibold tabular-nums">
              {r.correct} of {r.total}
            </dd>
          </div>
        )}
        {c.total > 0 && (
          <div className={`py-3 ${r.total > 0 ? "pl-3" : "pr-3"}`}>
            <dt className="text-sm text-ink-soft">Quick check right first time</dt>
            <dd className="text-2xl font-semibold tabular-nums">
              {c.correct} of {c.total}
            </dd>
          </div>
        )}
      </dl>}

      {learned.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">
            {learned.length === 1 ? "Your new word" : `Your ${learned.length} new words`}
            <span className="block font-normal text-ink-soft">They come back for review tomorrow.</span>
          </h2>
          <ul className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5">
            {learned.map((w) => (
              <li key={w.id} className={`${karte(w.article)} overflow-hidden`}>
                {w.imageUrl && <img src={w.imageUrl} alt="" className="aspect-[4/3] w-full object-cover" />}
                <p className="px-2.5 pt-1.5 font-semibold [overflow-wrap:anywhere]">
                  <WordText german={w.german} article={w.article} />
                </p>
                <p className="px-2.5 pb-2 text-sm text-ink-soft">{w.english}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* left-aligned on wider screens, in line with the heading and tiles */}
      <Link to="/" className="btn-primary md:inline-block md:w-auto md:px-12">
        Back to today
      </Link>
    </div>
  );
}
