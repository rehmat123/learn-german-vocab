# Request

"when the answer is wrong the green bar above not quite should be red and when correct it should be green"

## Context (from screenshot + orchestrator investigation)
- After answering a quiz question, the result panel in `client/src/components/QuizCard.tsx:135` uses `karte(result.word.article)`, so its thick top border takes the word's **gender colour** (das = green, die = red/rose, der = blue).
- The user answered wrong ("Not quite") on "das Krankenhaus" and saw a green top bar — confusing, because it looks like "correct".
- Desired: the result panel's top bar is red (`--color-wrong`) when the answer is wrong and green (`--color-correct`) when correct, regardless of the word's gender.
- Tokens exist in `client/src/index.css`: `--color-correct: #16803c`, `--color-wrong: #c42b1c`. `.karte` uses `--line` for `border-top`; `.karte-der/die/das` set `--line`.
- Gender colouring on the article text itself ("das" in green) and on the learn-card (`WordCard`) and summary cards must stay unchanged.
