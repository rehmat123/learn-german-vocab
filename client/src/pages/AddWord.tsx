import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Article, type Word, type WordInput, type WordSuggestion } from "../api";
import ImagePicker, { type PickedImage } from "../components/ImagePicker";
import WordImage from "../components/WordImage";
import Icon from "../components/Icon";

type Form = Required<Pick<WordInput, "german" | "article" | "english" | "partOfSpeech" | "topic" | "sentenceDe" | "sentenceEn">>;

const empty: Form = { german: "", article: null, english: "", partOfSpeech: "noun", topic: "my words", sentenceDe: "", sentenceEn: "" };

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      {children}
    </label>
  );
}

// Same "learner-chosen" rule as learnerContext() in server/src/lib/ai.ts — keep them in sync.
// Form defaults (type "noun" without an article, topic "my words", empty text) are not choices.
const textChosen = (v: string) => v.trim() !== "";
const typeChosen = (f: Form) => f.article !== null || f.partOfSpeech !== "noun";
const topicChosen = (t: string) => t.trim() !== "" && t.trim().toLowerCase() !== empty.topic;

/**
 * The AI suggestion merged into the form: the corrected German word (unless it was edited while the request ran),
 * and only the fields the learner has not filled or chosen.
 */
function merge(f: Form, s: WordSuggestion, sent: string): Form {
  const type = typeChosen(f)
    ? { partOfSpeech: f.partOfSpeech, article: f.article }
    : { partOfSpeech: s.partOfSpeech, article: s.partOfSpeech === "noun" ? s.article : null };
  return {
    german: f.german === sent ? s.german : f.german,
    english: textChosen(f.english) ? f.english : s.english,
    sentenceDe: textChosen(f.sentenceDe) ? f.sentenceDe : s.sentenceDe,
    sentenceEn: textChosen(f.sentenceEn) ? f.sentenceEn : s.sentenceEn,
    topic: topicChosen(f.topic) ? f.topic : s.topic,
    ...type,
  };
}

const ARTICLE_BG ={ der: "bg-der", die: "bg-die", das: "bg-das" } as const;
const ARTICLE_TEXT = { der: "text-der", die: "text-die", das: "text-das" } as const;

const input = "field";

/** Add a new word, or edit an existing one (when the route has :id). */
export default function AddWord() {
  const { id } = useParams();
  const editing = id !== undefined;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const existing = useQuery({ queryKey: ["word", id], queryFn: () => api.word(Number(id)), enabled: editing });
  const [form, setForm] = useState<Form>(empty);
  const [image, setImage] = useState<PickedImage | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Success message; a freshly created word arrives here with one in router state.
  const location = useLocation();
  const [notice, setNotice] = useState<string | null>(null);
  // AI autofill (add mode only); its messages show under the AI button, where the learner is looking.
  const [filling, setFilling] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  // The latest form, read once after the AI answer arrives (not inside a setForm updater, which must stay pure).
  const formRef = useRef(form);
  formRef.current = form;
  // /words/new → /words/:id/edit reuses this component, so read the message on every navigation.
  useEffect(() => {
    setNotice((location.state as { notice?: string } | null)?.notice ?? null);
    setError(null);
    setAiError(null);
    setAiNotice(null);
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!editing) {
      setForm(empty);
      setImage(null);
      setShowPicker(false);
      return;
    }
    const w = existing.data;
    if (!w) return;
    setForm({
      german: w.german,
      article: w.article,
      english: w.english,
      partOfSpeech: w.partOfSpeech as Form["partOfSpeech"],
      topic: w.topic,
      sentenceDe: w.sentenceDe,
      sentenceEn: w.sentenceEn,
    });
    setImage(w.imageUrl ? { url: w.imageUrl, credit: w.imageCredit, creditUrl: w.imageCreditUrl } : null);
    setShowPicker(false);
  }, [editing, existing.data]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setNotice(null);
    if (k === "german") {
      setAiError(null);
      setAiNotice(null);
    }
    setForm((f) => ({ ...f, [k]: v }));
  };

  async function fillWithAi() {
    const sent = form.german;
    setFilling(true);
    setNotice(null);
    setError(null);
    setAiError(null);
    setAiNotice(null);
    try {
      const s = await api.suggestWord(form);
      // Read once: did the learner edit the German word while the request was running?
      const germanReplaced = formRef.current.german === sent;
      setForm((f) => merge(f, s, sent));
      setAiNotice(
        germanReplaced && s.german !== sent.trim()
          ? `Corrected "${sent.trim()}" to "${s.german}". Check the details, then add the word.`
          : "Filled in by AI. Check the details, then add the word.",
      );
    } catch (err) {
      setAiError((err as Error).message);
    } finally {
      setFilling(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const imageFields = image
        ? { imageUrl: image.url, imageCredit: image.credit, imageCreditUrl: image.creditUrl }
        : {};
      if (editing && existing.data) {
        // Only send changed fields, so seed sentences keep their [gap] markers unless you edit them.
        const w = existing.data;
        const changed: Partial<WordInput> = {};
        (Object.keys(form) as (keyof Form)[]).forEach((k) => {
          if (form[k] !== (w as unknown as Form)[k]) (changed as Record<string, unknown>)[k] = form[k];
        });
        if (image && image.url !== w.imageUrl) Object.assign(changed, imageFields);
        if (Object.keys(changed).length === 0) {
          setNotice("No changes to save.");
          return;
        }
        const updated = await api.updateWord(w.id, changed);
        queryClient.setQueryData(["word", id], updated);
        await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "word" });
        setNotice("Changes saved");
      } else {
        const created = await api.createWord({ ...form, article: form.partOfSpeech === "noun" ? form.article : null, imageQuery: form.english, ...imageFields });
        await queryClient.invalidateQueries();
        navigate(`/words/${created.id}/edit`, { state: { notice: `"${created.display}" added` } });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function reset(w: Word) {
    if (!confirm(`Start learning "${w.display}" from scratch? Its review history stays, but it becomes a new word again.`)) return;
    await api.resetWord(w.id);
    await queryClient.invalidateQueries();
    navigate("/words");
  }

  async function remove(w: Word) {
    if (!confirm(`Delete "${w.display}" permanently?`)) return;
    await api.deleteWord(w.id);
    await queryClient.invalidateQueries();
    navigate("/words");
  }

  if (editing && existing.isLoading) return <p className="pt-20 text-center text-ink-soft">Loading…</p>;

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="flex items-center gap-1 pt-2">
        {editing && (
          <button type="button" onClick={() => navigate(-1)} className="-ml-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-soft hover:bg-ground active:bg-ground" aria-label="Back">
            <Icon name="back" />
          </button>
        )}
        <h1 className="text-[2rem] leading-tight font-bold tracking-tight">{editing ? "Edit word" : "Add a word"}</h1>
      </div>

      {/* desktop: fields on the left, picture and picker on the right */}
      <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8 lg:space-y-0">
        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_2fr] gap-3">
            <Field label="Type">
              <select className={input} value={form.partOfSpeech} onChange={(e) => set("partOfSpeech", e.target.value as Form["partOfSpeech"])}>
                <option value="noun">noun</option>
                <option value="verb">verb</option>
                <option value="adjective">adjective</option>
                <option value="other">other</option>
              </select>
            </Field>
            {form.partOfSpeech === "noun" ? (
              <Field label="Article">
                <div className="flex gap-1.5">
                  {(["der", "die", "das"] as const).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => set("article", a as Article)}
                      aria-pressed={form.article === a}
                      className={`flex-1 rounded-lg border py-2.5 font-semibold ${
                        form.article === a ? `${ARTICLE_BG[a]} border-transparent text-white` : `${ARTICLE_TEXT[a]} border-rule bg-paper`
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>
              </Field>
            ) : (
              <div />
            )}
          </div>

          <Field label="German word">
            <input className={input} value={form.german} onChange={(e) => set("german", e.target.value)} required maxLength={60} placeholder="z.B. Erfahrung" autoCapitalize="none" />
          </Field>
          {!editing && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={fillWithAi}
                disabled={!form.german.trim() || filling || saving}
                className="btn-quiet inline-flex w-full items-center justify-center gap-2 disabled:opacity-60"
              >
                <Icon name="sparkle" size={20} />
                {filling ? "Thinking…" : "Fill in with AI"}
              </button>
              <div aria-live="polite">
                {aiError && (
                  <p className="rounded-md border border-wrong/40 bg-paper px-4 py-3 font-medium text-wrong">{aiError}</p>
                )}
                {aiNotice && !aiError && (
                  <p className="flex items-center gap-2 rounded-md border border-correct/40 bg-paper px-4 py-3 font-medium text-correct"><Icon name="check" size={20} />{aiNotice}</p>
                )}
              </div>
            </div>
          )}
          <Field label="English meaning">
            <input className={input} value={form.english} onChange={(e) => set("english", e.target.value)} required placeholder="e.g. experience" />
          </Field>
          <Field label="Example sentence (German)">
            <textarea className={input} rows={2} value={form.sentenceDe} onChange={(e) => set("sentenceDe", e.target.value)} required />
          </Field>
          <Field label="Sentence translation (English)">
            <textarea className={input} rows={2} value={form.sentenceEn} onChange={(e) => set("sentenceEn", e.target.value)} required />
          </Field>
          <Field label="Topic">
            <input className={input} value={form.topic} onChange={(e) => set("topic", e.target.value)} />
          </Field>
        </div>

        <div className="space-y-2">
          <span className="text-sm font-medium">Picture</span>
          {image && (
            <WordImage url={image.url} credit={image.credit} creditUrl={image.creditUrl} alt="Chosen picture" className="aspect-[4/3] w-full" />
          )}
          {showPicker ? (
            <ImagePicker
              initialQuery={existing.data?.imageQuery ?? form.english}
              onPick={(img) => {
                setNotice(null);
                setImage(img);
                setShowPicker(false);
              }}
            />
          ) : (
            <button type="button" onClick={() => setShowPicker(true)} className="btn-quiet w-full">
              {image ? "Change picture" : "Choose a picture"}
            </button>
          )}
        </div>
      </div>

      {/* save area: under the left column on desktop (half width minus half the gap) */}
      <div className="space-y-4 lg:w-[calc(50%-1rem)]">
        <div aria-live="polite">
          {error && (
            <p className="rounded-md border border-wrong/40 bg-paper px-4 py-3 font-medium text-wrong">Couldn't save the word: {error}</p>
          )}
          {notice && !error && (
            <p className="flex items-center gap-2 rounded-md border border-correct/40 bg-paper px-4 py-3 font-medium text-correct"><Icon name="check" size={20} />{notice}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={saving || (form.partOfSpeech === "noun" && !form.article)}
          className="btn-primary"
        >
          {saving ? "Saving…" : editing ? "Save changes" : "Add word"}
        </button>
        {form.partOfSpeech === "noun" && !form.article && <p className="-mt-2 text-center text-sm text-ink-soft">Pick der, die or das to add a noun.</p>}

        {editing && existing.data && (
          <div className="flex gap-3 pt-2">
            {existing.data.progress && (
              <button type="button" onClick={() => reset(existing.data!)} className="btn-quiet flex-1 text-sm">
                Re-learn from scratch
              </button>
            )}
            <button type="button" onClick={() => remove(existing.data!)} className="btn-quiet flex-1 text-sm text-wrong">
              Delete word
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
