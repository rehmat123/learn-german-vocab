let germanVoice: SpeechSynthesisVoice | null = null;

function pickVoice() {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  germanVoice = voices.find((v) => v.lang === "de-DE") ?? voices.find((v) => v.lang.startsWith("de")) ?? null;
}

if (typeof window !== "undefined" && "speechSynthesis" in window) {
  pickVoice();
  window.speechSynthesis.addEventListener?.("voiceschanged", pickVoice);
}

export const speechSupported = typeof window !== "undefined" && "speechSynthesis" in window;

/** Read German text aloud with the browser's built-in voice. */
export function speak(text: string, rate = 0.9) {
  if (!speechSupported) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "de-DE";
  u.rate = rate;
  if (germanVoice) u.voice = germanVoice;
  window.speechSynthesis.speak(u);
}
