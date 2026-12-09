import { useState } from "react";

interface Props {
  url: string | null | undefined;
  credit?: string | null;
  creditUrl?: string | null;
  alt: string;
  /** shown big in the placeholder when there's no picture */
  fallbackText?: string;
  className?: string;
}

const UNSPLASH = "https://unsplash.com/?utm_source=german_vocab_trainer&utm_medium=referral";

export default function WordImage({ url, credit, creditUrl, alt, fallbackText, className = "" }: Props) {
  const [failed, setFailed] = useState(false);
  const show = url && !failed;

  return (
    <figure className={`relative overflow-hidden rounded-md bg-seq-0 ${className}`}>
      {show ? (
        <img src={url} alt={alt} className="h-full w-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <div className="flex h-full w-full items-center justify-center p-4 text-center">
          <span className="min-w-0 text-2xl font-semibold text-ink-soft [overflow-wrap:anywhere] sm:text-3xl">
            {fallbackText ?? "No picture yet"}
          </span>
        </div>
      )}
      {show && credit && (
        <figcaption className="absolute right-0 bottom-0 rounded-tl-md bg-ink/60 px-2 py-0.5 text-[11px] text-white">
          Photo by{" "}
          <a href={creditUrl ?? UNSPLASH} target="_blank" rel="noreferrer" className="underline">
            {credit}
          </a>{" "}
          on{" "}
          <a href={UNSPLASH} target="_blank" rel="noreferrer" className="underline">
            Unsplash
          </a>
        </figcaption>
      )}
    </figure>
  );
}
