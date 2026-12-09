export interface ImageResult {
  url: string;
  thumbUrl: string;
  credit: string;
  creditUrl: string;
}

const API = "https://api.unsplash.com";
// Unsplash asks apps to add UTM params to attribution links.
const UTM = "utm_source=german_vocab_trainer&utm_medium=referral";

export function unsplashConfigured(): boolean {
  return Boolean(process.env.UNSPLASH_ACCESS_KEY);
}

export async function searchImages(query: string, page = 1, perPage = 4): Promise<ImageResult[]> {
  const key = process.env.UNSPLASH_ACCESS_KEY;
  if (!key) return [];

  const url = new URL(`${API}/search/photos`);
  url.searchParams.set("query", query);
  url.searchParams.set("page", String(page));
  url.searchParams.set("per_page", String(perPage));
  url.searchParams.set("orientation", "landscape");
  url.searchParams.set("content_filter", "high");

  const res = await fetch(url, { headers: { Authorization: `Client-ID ${key}`, "Accept-Version": "v1" } });
  if (!res.ok) {
    console.warn(`Unsplash search failed (${res.status}) for "${query}"`);
    return [];
  }
  const data = (await res.json()) as {
    results: { urls: { small: string; thumb: string }; user: { name: string; links: { html: string } } }[];
  };
  return data.results.map((r) => ({
    url: r.urls.small,
    thumbUrl: r.urls.thumb,
    credit: r.user.name,
    creditUrl: `${r.user.links.html}?${UTM}`,
  }));
}

export const UNSPLASH_HOME = `https://unsplash.com/?${UTM}`;
