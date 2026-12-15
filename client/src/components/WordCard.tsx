import type { Word } from "../api";
import SpeakButton from "./SpeakButton";
import WordImage from "./WordImage";
import WordText, { karte } from "./WordText";

/** The "learn" card: an index card whose header line takes the word's gender colour. */
export default function WordCard({ word }: { word: Word }) {
  return (
    // Desktop: picture beside the text. The column is capped near the photo's 400px native width,
    // and the picture keeps 4:3 at the top so a portrait photo can't stretch the card.
    <article className={`${karte(word.article)} overflow-hidden lg:grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]`}>
      <WordImage
        url={word.imageUrl}
        credit={word.imageCredit}
        creditUrl={word.imageCreditUrl}
        alt={word.english}
        fallbackText={word.display}
        className="aspect-[4/3] w-full rounded-none lg:self-start"
      />
      <div className="space-y-4 px-5 pt-4 pb-5 lg:p-8">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[2.5rem] leading-[1.1] font-semibold tracking-tight [overflow-wrap:anywhere]">
              <WordText german={word.german} article={word.article} />
            </h2>
            <p className="mt-1.5 text-lg text-ink-soft">{word.english}</p>
          </div>
          <SpeakButton text={word.display} label="Hear word" />
        </div>

        <div className="border-t border-rule pt-3">
          <div className="flex items-start justify-between gap-3">
            <p className="ruled flex-1 text-lg font-medium">{word.sentenceDe}</p>
            <SpeakButton text={word.sentenceDe} label="Hear sentence" small />
          </div>
          <p className="mt-1 text-ink-soft italic">{word.sentenceEn}</p>
        </div>

        <ul className="flex flex-wrap gap-1.5 text-sm text-ink-soft" aria-label="Word details">
          <li className="rounded-full border border-rule px-2.5 py-0.5">{word.partOfSpeech}</li>
          <li className="rounded-full border border-rule px-2.5 py-0.5">{word.topic}</li>
        </ul>
      </div>
    </article>
  );
}
