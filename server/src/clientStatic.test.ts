import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express, { type Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serveClient } from "./clientStatic.js";

// A fake Vite dist folder. No database: this file imports only express and clientStatic.
const INDEX = "<!doctype html><title>Wortschatz</title>";
const BUNDLE = "console.log('app');";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"/>';
let dir: string;
let app: Express;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "client-static-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "index.html"), INDEX);
  fs.writeFileSync(path.join(dir, "assets", "app-abc123.js"), BUNDLE);
  fs.writeFileSync(path.join(dir, "icon.svg"), SVG);
  app = express();
  serveClient(app, dir);
});

afterAll(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

describe("serveClient", () => {
  it.each(["/", "/words/5/edit"])("sends index.html for %s with no-cache", async (url) => {
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/html/);
    expect(res.text).toBe(INDEX);
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  it("lets the browser revalidate index.html cheaply with its ETag (304)", async () => {
    const first = await request(app).get("/");
    const etag = first.headers["etag"];
    expect(etag).toBeTruthy();
    const again = await request(app).get("/").set("If-None-Match", etag);
    expect(again.status).toBe(304);
  });

  it("serves hashed assets as JavaScript, cached for a year and immutable", async () => {
    const res = await request(app).get("/assets/app-abc123.js");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/javascript/);
    expect(res.text).toBe(BUNDLE);
    expect(res.headers["cache-control"]).toContain("max-age=31536000");
    expect(res.headers["cache-control"]).toContain("immutable");
  });

  it("serves other public files as themselves, with the default revalidation", async () => {
    const res = await request(app).get("/icon.svg");
    expect(res.status).toBe(200);
    // The real file from the root static mount, not the index.html fallback.
    expect(res.headers["content-type"]).toMatch(/svg/);
    // supertest may buffer image/* into res.body instead of res.text.
    const body = typeof res.text === "string" ? res.text : Buffer.from(res.body as Buffer).toString("utf8");
    expect(body).toBe(SVG);
    expect(body).not.toBe(INDEX);
    // Default express.static header: not the fallback's no-cache, not the assets' immutable.
    expect(res.headers["cache-control"]).toBe("public, max-age=0");
  });

  // Accepted edge (plan "Known edge"): a direct /index.html request is served by the root
  // static mount with the default header, not no-cache. Pinned so a change is deliberate.
  it("serves a direct /index.html request with the default header (accepted)", async () => {
    const res = await request(app).get("/index.html");
    expect(res.status).toBe(200);
    expect(res.text).toBe(INDEX);
    expect(res.headers["cache-control"]).toBe("public, max-age=0");
  });

  // Accepted edge (plan Out of scope): a missing hashed asset falls through to the SPA
  // fallback and gets index.html with 200. Pinned so a change is deliberate.
  it("answers a missing /assets file with the index.html fallback (accepted)", async () => {
    const res = await request(app).get("/assets/missing-xyz.js");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/html/);
    expect(res.text).toBe(INDEX);
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  it("does not answer /api paths with index.html", async () => {
    const res = await request(app).get("/api/anything");
    expect(res.status).toBe(404);
    expect(res.text).not.toBe(INDEX);
  });
});
