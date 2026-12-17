import express, { Router, type ErrorRequestHandler } from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { ZodError } from "zod";
import { serveClient } from "./clientStatic.js";
import { AiError } from "./lib/ai.js";
import { requireAuth } from "./lib/auth.js";
import { TooManyRequestsError } from "./lib/rateLimit.js";
import { authRouter } from "./routes/auth.js";
import { sessionRouter } from "./routes/session.js";
import { wordsRouter } from "./routes/words.js";
import { statsRouter } from "./routes/stats.js";

export const app = express();
app.disable("x-powered-by");
// Behind a hosting proxy (e.g. Render), set TRUST_PROXY=1 so req.ip is the client's address taken from the
// header the proxy itself appends, not the proxy's. Unset locally: nothing can spoof X-Forwarded-For then.
const trustProxy = Number(process.env.TRUST_PROXY);
if (Number.isInteger(trustProxy) && trustProxy > 0) app.set("trust proxy", trustProxy);
// Default cors(): no Access-Control-Allow-Credentials, so other origins cannot make credentialed reads.
app.use(cors());
app.use(express.json());

// Public auth routes (me/password apply requireAuth themselves), then everything else needs a session
// (cookie for the web app, or `Authorization: Bearer <token>` for apps).
const apiRouter = Router();
apiRouter.use(authRouter);
apiRouter.use(requireAuth, sessionRouter, wordsRouter, statsRouter);

// /api/v1 must be mounted first: the /api mount would see /api/v1/auth/login as /v1/auth/login, match no
// auth route and answer 401 from requireAuth. /api stays for backward compatibility.
app.use("/api/v1", apiRouter);
app.use("/api", apiRouter);

// In production, serve the built React app from the same port.
// index.html is sent no-cache, so users get the new UI after a deploy without a hard refresh.
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/dist");
if (fs.existsSync(clientDist)) {
  serveClient(app, clientDist);
}

/** Prisma reports the violated unique constraint as field names (array) or as the index name (string). */
function uniqueTarget(err: { meta?: { target?: unknown } }): string {
  const target = err.meta?.target;
  return Array.isArray(target) ? target.join(",") : String(target ?? "");
}

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const msg = err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return res.status(400).json({ error: msg, issues: err.issues });
  }
  if (err instanceof TooManyRequestsError) return res.status(429).json({ error: err.message });
  if (err instanceof AiError) return res.status(err.status).json({ error: err.message });
  if (err?.code === "P2002") {
    const target = uniqueTarget(err);
    if (target.includes("username")) return res.status(409).json({ error: "That username is taken" });
    if (target.includes("email")) return res.status(409).json({ error: "That email is already in use" });
    return res.status(409).json({ error: "Another word with the same German word and article already exists" });
  }
  if (err?.code === "P2025") return res.status(404).json({ error: "Word not found" });
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
};
app.use(onError);
