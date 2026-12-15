import express, { type Express } from "express";
import path from "node:path";

/**
 * Serve the built React app from `dir` (Vite's dist folder). Mount after the API routes.
 * Only imports express and node:path, so it can be tested without the database.
 */
export function serveClient(app: Express, dir: string) {
  // Vite puts a content hash in every file name under assets/, so a URL there never changes its content.
  app.use("/assets", express.static(path.join(dir, "assets"), { immutable: true, maxAge: "1y" }));
  // Other files (icon, manifest) keep the default revalidation. index: false sends "/" to the fallback below.
  app.use(express.static(dir, { index: false }));
  // index.html is no-cache: after a deploy, browsers must revalidate it to pick up the new hashed bundle.
  app.get(/^\/(?!api).*/, (_req, res) => {
    res.set("Cache-Control", "no-cache");
    res.sendFile(path.join(dir, "index.html"));
  });
}
