import { useState } from "react";
import { api, type ImageResult } from "../api";

export interface PickedImage {
  url: string;
  credit: string | null;
  creditUrl: string | null;
}

/** Search Unsplash and pick one of 4 photos, or paste your own image URL. */
export default function ImagePicker({ initialQuery, onPick }: { initialQuery: string; onPick: (img: PickedImage) => void }) {
  const [query, setQuery] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<ImageResult[]>([]);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(false);
  const [ownUrl, setOwnUrl] = useState("");

  async function search(p: number) {
    if (!query.trim()) return;
    setLoading(true);
    try {
      const r = await api.searchImages(query.trim(), p);
      setConfigured(r.configured);
      setResults(r.results);
      setPage(p);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3 rounded-md border border-rule bg-paper p-3">
      <div className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              search(1);
            }
          }}
          placeholder="Search photos (in English)"
          aria-label="Search photos"
          className="field min-w-0 flex-1"
        />
        <button type="button" onClick={() => search(1)} disabled={loading} className="rounded-lg bg-brand px-4 font-semibold text-white disabled:opacity-60">
          {loading ? "Searching…" : "Search"}
        </button>
      </div>

      {!configured && (
        <p className="text-sm text-ink-soft">
          Photo search needs an Unsplash key: set <code>UNSPLASH_ACCESS_KEY</code> in <code>server/.env</code>. You can still paste an image URL below.
        </p>
      )}

      {results.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-2">
            {results.map((r) => (
              <button
                key={r.url}
                type="button"
                onClick={() => onPick({ url: r.url, credit: r.credit, creditUrl: r.creditUrl })}
                className="overflow-hidden rounded-md border border-rule active:outline-3 active:outline-ink"
              >
                <img src={r.thumbUrl} alt={`Photo by ${r.credit}`} className="aspect-[4/3] w-full object-cover" />
              </button>
            ))}
          </div>
          <button type="button" onClick={() => search(page + 1)} className="btn-quiet w-full text-sm">
            Show other photos
          </button>
        </>
      )}

      <div className="flex gap-2">
        <input
          value={ownUrl}
          onChange={(e) => setOwnUrl(e.target.value)}
          placeholder="…or paste an image URL"
          inputMode="url"
          aria-label="Image URL"
          className="field min-w-0 flex-1 text-sm"
        />
        <button
          type="button"
          disabled={!/^https?:\/\//.test(ownUrl)}
          onClick={() => onPick({ url: ownUrl, credit: null, creditUrl: null })}
          className="rounded-lg bg-brand px-4 text-sm font-semibold text-white disabled:opacity-40"
        >
          Use
        </button>
      </div>
    </div>
  );
}
