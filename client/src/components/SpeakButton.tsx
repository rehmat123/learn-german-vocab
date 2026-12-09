import { speak, speechSupported } from "../speech";
import Icon from "./Icon";

export default function SpeakButton({ text, label = "Listen", small }: { text: string; label?: string; small?: boolean }) {
  if (!speechSupported) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        speak(text);
      }}
      aria-label={`${label}: ${text}`}
      title={label}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand active:bg-brand-mid ${
        small ? "h-9 w-9" : "h-12 w-12"
      }`}
    >
      <Icon name="speaker" size={small ? 18 : 22} />
    </button>
  );
}
