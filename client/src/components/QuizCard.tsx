import { useEffect, useRef, useState } from "react";
import { api, type QuizQuestion, type ReviewMode, type ReviewResult } from "../api";
import Icon from "./Icon";
import SpeakButton from "./SpeakButton";
import WordImage from "./WordImage";
import WordText, { OptionText } from "./WordText";

const TITLES = {
  picture: "Which word is this?",
  meaning: "What does this mean?",
  gap: "Which word fills the gap?",
};

function formatDue(iso: string | null) {
  if (!iso) return null;
  const days = Math.round((new Date(iso).getTime() - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return "later today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

interface Props {
  question: QuizQuestion;
  mode: ReviewMode;
  onDone: (correct: boolean) => void;
}

/** One multiple-choice question. Remount (via `key`) for each new question. */
export default function QuizCard({ question, mode, onDone }: Props) {
  const startedAt = useRef(performance.now());
  const [choice, setChoice] = useState<string | null>(null);
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(option: string) {
    if (choice) return;
    setChoice(option);
    try {
      const r = await api.review({
        wordId: question.wordId,
        quizType: question.type,
        choice: option,
        responseMs: Math.round(performance.now() - startedAt.current),
        mode,
      });
      setResult(r);
    } catch (e) {
      setError((e as Error).message);
      setChoice(null);
    }
  }

  // On a laptop, number keys 1–4 pick an answer.
  const answerRef = useRef(answer);
  answerRef.current = answer;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const opt = question.options[Number(e.key) - 1];
      if (opt) answerRef.current(opt);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [question.options]);

  const { prompt } = question;
  const isCorrect = (opt: string) => !!result && opt.toLowerCase() === result.correctAnswer.toLowerCase();

  function optionClass(opt: string) {
    const base = "flex w-full items-center gap-3 rounded-[10px] border bg-paper px-4 py-3.5 text-left text-lg font-medium transition-colors";
    if (!result) {
      return `${base} enabled:hover:bg-ground active:bg-ground ${choice === opt ? "border-brand border-2 bg-brand-soft" : "border-rule"}`;
    }
    if (isCorrect(opt)) return `${base} border-2 border-correct`;
    if (opt === choice) return `${base} border-2 border-wrong`;
    return `${base} border-rule opacity-50`;
  }

  return (
    // Desktop: the prompt (capped near the photo's native width) stays in view beside the options.
    <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start lg:gap-8 lg:space-y-0">
      <div className="space-y-4 lg:sticky lg:top-4">
        <h2 className="text-lg font-semibold">{TITLES[question.type]}</h2>

        {question.type === "picture" && (
          <WordImage
            url={prompt.imageUrl}
            credit={prompt.imageCredit}
            creditUrl={prompt.imageCreditUrl}
            alt="The word to guess"
            className="aspect-[4/3] w-full"
          />
        )}

        {question.type === "meaning" && prompt.german && (
          <div className="panel flex items-center justify-between gap-3 p-5">
            <p className="text-[2rem] leading-tight font-semibold tracking-tight">
              <OptionText text={prompt.german} />
            </p>
            <SpeakButton text={prompt.german} />
          </div>
        )}

        {question.type === "gap" && (
          <div className="panel px-5 pt-3 pb-4">
            <p className="ruled text-xl font-medium">{prompt.sentence}</p>
            <p className="mt-1 text-ink-soft italic">{prompt.sentenceEn}</p>
          </div>
        )}
      </div>

      <div className="space-y-4">
        <div className="grid gap-2">
          {question.options.map((opt, i) => (
            <button key={opt} type="button" className={optionClass(opt)} onClick={() => answer(opt)} disabled={!!choice}>
              <span className="hidden w-5 shrink-0 text-sm text-ink-soft tabular-nums sm:inline" aria-hidden>
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">{question.type === "meaning" ? opt : <OptionText text={opt} />}</span>
              {result && isCorrect(opt) && (
                <>
                  <Icon name="check" className="shrink-0 text-correct" />
                  <span className="sr-only">(correct answer)</span>
                </>
              )}
              {result && !isCorrect(opt) && opt === choice && (
                <>
                  <Icon name="cross" className="shrink-0 text-wrong" />
                  <span className="sr-only">(your answer)</span>
                </>
              )}
            </button>
          ))}
        </div>

        {error && <p className="text-wrong">Your answer wasn't saved ({error}). Pick it again to retry.</p>}

        {result && (
          <div
            className={`karte ${result.correct ? "karte-correct" : "karte-wrong"} animate-rise space-y-4 p-5`}
            role="status"
          >
            <p className={`flex items-center gap-2 text-lg font-semibold ${result.correct ? "text-correct" : "text-wrong"}`}>
              <Icon name={result.correct ? "check" : "cross"} />
              {result.correct ? "Richtig!" : "Not quite"}
            </p>
            {!result.correct && (
              <p className="-mt-2">
                The answer is <strong>{result.correctAnswer}</strong>.
              </p>
            )}

            <div className="flex items-center gap-3">
              {result.word.imageUrl && question.type !== "picture" && (
                <img src={result.word.imageUrl} alt="" className="h-16 w-16 shrink-0 rounded-md object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-2xl font-semibold [overflow-wrap:anywhere]">
                  <WordText german={result.word.german} article={result.word.article} />
                </p>
                <p className="text-ink-soft">{result.word.english}</p>
              </div>
              <SpeakButton text={result.word.display} label="Hear word" small />
            </div>

            <div className="flex items-start gap-3 border-t border-rule pt-3">
              <div className="flex-1">
                <p className="ruled">{result.word.sentenceDe}</p>
                <p className="text-ink-soft italic">{result.word.sentenceEn}</p>
              </div>
              <SpeakButton text={result.word.sentenceDe} label="Hear sentence" small />
            </div>

            {mode === "review" && result.nextDue && (
              <p className="text-sm text-ink-soft">You'll see this word again {formatDue(result.nextDue)}.</p>
            )}
            <button type="button" autoFocus onClick={() => onDone(result.correct)} className="btn-primary">
              Weiter
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
