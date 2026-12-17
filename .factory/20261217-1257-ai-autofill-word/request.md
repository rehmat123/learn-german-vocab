# Feature request

I want to add a LLM feature in this app now.. like user can add a new word with a spelling mistake and when click a AI button it will autocrrect the word and fill all the English meaning
e.g. experience
Example sentence (German)

Sentence translation (English)

Topic text for creating new word.. use claude API for this and we already have ANTHROPIC_API_KEY in env

# Orchestrator notes (Claude API facts, from the claude-api skill)

- Project is JS/TS: use the official `@anthropic-ai/sdk` package (no raw fetch to the API). `new Anthropic()` reads `ANTHROPIC_API_KEY` from the environment.
- The key must stay server-side; the browser calls the app's own server endpoint.
- Do NOT read or edit `.env` files (blocked by policy). Assume `ANTHROPIC_API_KEY` is set in the server's environment (locally and on the deploy host, see render.yaml).
- Model: `claude-opus-5-5` (default). Thinking cannot be disabled on it; control cost/latency with `output_config: { effort: "low" }`.
- Get JSON back with structured outputs: `output_config: { format: { type: "json_schema", schema: {...} } }` (or `client.messages.parse()`); forced `tool_choice` returns 400 on this model; assistant prefill returns 400.
- Check `stop_reason` before reading content (`refusal`, `max_tokens`). Use typed SDK errors (`Anthropic.APIError`, `RateLimitError`, ...), not string matching.
- Default for claude-opus-5-5: server-side refusal fallback via `client.beta.messages.create({ betas: ["server-side-fallback-2026-07-01"], fallbacks: "default", ... })` — planner may decide whether worth it for this simple call.
- Tests must mock the SDK; never call the real API in tests.
