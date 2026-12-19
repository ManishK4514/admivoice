// Local dev server — mirrors the Vercel setup (public/ static + api/ handlers + vercel.json rewrites).
// Zero dependencies. Run: npm start
import http from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(ROOT, "public");

// load .env before importing handlers
const envPath = join(ROOT, ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const core = await import("./lib/core.js");

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

const routes = [
  [/^\/api\/demo-call$/, core.handleDemoCall],
  [/^\/api\/sync$/, core.handleSync],
  [/^\/api\/pipeline$/, core.handlePipeline],
  [/^\/api\/campaign$/, core.handleCampaign],
  [/^\/api\/showcase$/, core.handleShowcase],
  [/^\/api\/talk-session$/, core.handleTalkSession],
  [/^\/api\/calls\/([\w-]{8,64})\/recording$/, core.handleRecording],
  [/^\/api\/calls\/([\w-]{8,64})$/, core.handleCallStatus],
  [/^\/api\/leads$/, core.handleLeads],
  [/^\/api\/health$/, core.handleHealth],
];

async function serveStatic(res, pathname) {
  if (pathname === "/") pathname = "/index.html";
  else if (!extname(pathname)) pathname += ".html"; // cleanUrls, like Vercel
  const file = normalize(join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end("Forbidden"); }
  try {
    const buf = await readFile(file);
    res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(buf);
  } catch { res.writeHead(404); res.end("Not found"); }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    for (const [re, handler] of routes) {
      const m = url.pathname.match(re);
      if (m) {
        req.query = Object.fromEntries(url.searchParams);
        if (m[1]) req.query.id = m[1];
        return await handler(req, res);
      }
    }
    if (req.method === "GET") return await serveStatic(res, decodeURIComponent(url.pathname));
    res.writeHead(405); res.end("Method not allowed");
  } catch (e) {
    console.error(e);
    if (!res.headersSent) { res.writeHead(500, { "Content-Type": "application/json" }); res.end('{"error":"Something went wrong."}'); }
  }
}).listen(PORT, HOST, () => console.log(`AdmiVoice demo running at http://localhost:${PORT}  (dashboard: /dashboard)`));
