import "dotenv/config";
import { app } from "./app.js";
import { aiConfigured } from "./lib/ai.js";
import { describeMailerConfig } from "./lib/mailer.js";

const port = Number(process.env.PORT ?? 3001);
app.listen(port, "0.0.0.0", () => {
  console.log(`API listening on http://localhost:${port}`);
  if (!process.env.UNSPLASH_ACCESS_KEY) console.log("UNSPLASH_ACCESS_KEY not set: word cards will use placeholders.");
  if (!aiConfigured()) console.log("ANTHROPIC_API_KEY not set: AI autofill on the add-word form is disabled.");
  for (const line of describeMailerConfig()) {
    if (line.startsWith("WARNING:")) console.warn(line);
    else console.log(line);
  }
});
