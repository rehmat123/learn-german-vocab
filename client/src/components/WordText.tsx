import type { Article } from "../api";

export const articleColor: Record<string, string> = {
  der: "text-der",
  die: "text-die",
  das: "text-das",
};

/** Index-card classes whose header line takes the word's gender colour (ink when there's no article). */
export function karte(article: Article | null | undefined) {
  return article ? `karte karte-${article}` : "karte";
}

/** German word with its article coloured by gender (der blue, die red, das green). */
export default function WordText({ german, article, className = "" }: { german: string; article: Article; className?: string }) {
  return (
    <span className={className}>
      {article && <span className={`${articleColor[article]} font-semibold`}>{article} </span>}
      <span>{german}</span>
    </span>
  );
}

/** Colour the article inside an already-combined string like "die Bewerbung". */
export function OptionText({ text }: { text: string }) {
  const m = text.match(/^(der|die|das) (.+)$/);
  if (!m) return <>{text}</>;
  return <WordText article={m[1] as Article} german={m[2]} />;
}
