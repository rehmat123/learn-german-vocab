export type Article = "der" | "die" | "das" | null;
export type QuizType = "picture" | "meaning" | "gap";
export type ReviewMode = "review" | "retry" | "practice";

export interface Word {
  id: number;
  german: string;
  article: Article;
  display: string;
  english: string;
  partOfSpeech: string;
  level: string;
  topic: string;
  sentenceDe: string;
  sentenceEn: string;
  imageQuery: string;
  imageUrl: string | null;
  imageCredit: string | null;
  imageCreditUrl: string | null;
  source: "seed" | "custom";
  progress: {
    introducedAt: string;
    dueAt: string;
    intervalDays: number;
    correctCount: number;
    wrongCount: number;
  } | null;
}

export interface QuizQuestion {
  wordId: number;
  type: QuizType;
  prompt: {
    imageUrl?: string | null;
    imageCredit?: string | null;
    imageCreditUrl?: string | null;
    german?: string;
    sentence?: string;
    sentenceEn?: string;
  };
  options: string[];
}

export interface ReviewResult {
  correct: boolean;
  correctAnswer: string;
  nextDue: string | null;
  word: Word;
}

export interface TodaySession {
  due: QuizQuestion[];
  newWords: Word[];
  introducedToday: number;
  newWordsPerDay: number;
}

export interface Stats {
  totalWords: number;
  learned: number;
  dueNow: number;
  dueToday: number;
  streak: number;
  newRemaining: number;
  newWordsPerDay: number;
  activeToday: boolean;
  accuracy: number | null;
  history: { date: string; reviews: number; learned: number }[];
}

export interface Settings {
  newWordsPerDay: number;
}

export interface ImageResult {
  url: string;
  thumbUrl: string;
  credit: string;
  creditUrl: string;
}

export type WordInput = {
  german: string;
  article: Article;
  english: string;
  partOfSpeech: "noun" | "verb" | "adjective" | "other";
  topic?: string;
  sentenceDe: string;
  sentenceEn: string;
  imageQuery?: string;
  imageUrl?: string | null;
  imageCredit?: string | null;
  imageCreditUrl?: string | null;
};

/** What POST /words/suggest returns: Claude's corrected word and filled-in fields (nothing is saved). */
export type WordSuggestion = {
  german: string;
  partOfSpeech: WordInput["partOfSpeech"];
  article: Article;
  english: string;
  sentenceDe: string;
  sentenceEn: string;
  topic: string;
};

export interface AuthUser {
  id: number;
  username: string;
  /** null for accounts created before emails were required. */
  email: string | null;
}

/** Thrown by every API call that fails; `status` is 0 when the server could not be reached. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export const isUnauthorized = (err: unknown) => err instanceof ApiError && err.status === 401;

let onUnauthorized: (() => void) | null = null;

/** Called when a normal (non-auth) request gets a 401, i.e. the session has ended. Registered by AuthBoundary. */
export function setOnUnauthorized(handler: (() => void) | null) {
  onUnauthorized = handler;
}

/**
 * `authCall`: login, register, password reset and `me` never trigger the logged-out handler on 401,
 * so a wrong password shows an error instead of clearing the app and redirecting.
 */
async function request<T>(path: string, init?: RequestInit, opts: { authCall?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Is `npm run dev` still running in your terminal?");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // A JSON error is from our server (e.g. 503 "reset not available"); otherwise the dev proxy couldn't reach it.
    if (!body.error && (res.status === 502 || res.status === 503 || res.status === 504)) {
      throw new ApiError(res.status, "The API server isn't running. Start it with `npm run dev` in the project folder.");
    }
    if (res.status === 401 && !opts.authCall) onUnauthorized?.();
    throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

const post = <T,>(path: string, body?: unknown, opts?: { authCall?: boolean }) =>
  request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) }, opts);

const auth = { authCall: true };

export const api = {
  me: () => request<AuthUser>("/auth/me", undefined, auth),
  login: (body: { username: string; password: string }) => post<{ user: AuthUser }>("/auth/login", body, auth),
  register: (body: { username: string; email: string; password: string }) =>
    post<{ user: AuthUser }>("/auth/register", body, auth),
  logout: () => post<void>("/auth/logout", undefined, auth),
  changePassword: (body: { currentPassword: string; newPassword: string }) => post<void>("/auth/password", body),
  updateEmail: (body: { email: string; currentPassword: string }) =>
    request<AuthUser>("/auth/me", { method: "PATCH", body: JSON.stringify(body) }),
  requestReset: (login: string) => post<{ ok: true }>("/auth/password-reset/request", { login }, auth),
  confirmReset: (body: { token: string; newPassword: string }) =>
    post<{ user: AuthUser }>("/auth/password-reset/confirm", body, auth),

  today: () => request<TodaySession>("/session/today"),
  learn: (id: number) => post(`/words/${id}/learn`),
  quizNew: (ids: number[]) => request<QuizQuestion[]>(`/quiz/new?ids=${ids.join(",")}`),
  review: (body: { wordId: number; quizType: QuizType; choice: string; responseMs: number; mode: ReviewMode }) =>
    post<ReviewResult>("/reviews", body),
  words: (params: { status?: string; q?: string; topic?: string }) =>
    request<Word[]>(`/words?${new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][])}`),
  word: (id: number) => request<Word>(`/words/${id}`),
  topics: () => request<string[]>("/topics"),
  createWord: (body: WordInput) => post<Word>("/words", body),
  /** Sends the whole form; the server decides which values count as the learner's choices. */
  suggestWord: (body: Partial<WordInput> & { german: string }) => post<WordSuggestion>("/words/suggest", body),
  updateWord: (id: number, body: Partial<WordInput>) =>
    request<Word>(`/words/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteWord: (id: number) => request<void>(`/words/${id}`, { method: "DELETE" }),
  resetWord: (id: number) => post<void>(`/words/${id}/reset`),
  searchImages: (q: string, page = 1) =>
    request<{ configured: boolean; results: ImageResult[] }>(`/images/search?q=${encodeURIComponent(q)}&page=${page}`),
  stats: () => request<Stats>("/stats"),
  settings: () => request<Settings>("/settings"),
  saveSettings: (body: Settings) => request<Settings>("/settings", { method: "PUT", body: JSON.stringify(body) }),
};
