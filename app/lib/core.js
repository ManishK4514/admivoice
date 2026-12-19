// Shared logic for the AdmiVoice demo — used by Vercel functions (api/*.js) and the local server (server.js).
// Stateless: Bolna's execution history is the source of truth for leads, so it runs on serverless hosts.
import { Readable } from "node:stream";
import { getCollegeProfile, normalizeDomain } from "./college.js";

const COURSES = ["B.Tech CSE", "B.Tech AI and Data Science", "B.Tech ECE", "B.Tech ISE", "BCA", "MBA", "MBA Finance"];
const DEFAULT_COURSE = "B.Tech AI and Data Science";
const LANGUAGES = { en: "English", hi: "Hindi" };
const TERMINAL = new Set(["completed", "failed", "error", "no-answer", "busy", "canceled", "cancelled", "stopped", "balance-low"]);
const CALL_START_HOUR = 9, CALL_END_HOUR = 20; // IST — must match the agent's calling_guardrails
const ACTIVE = new Set(["queued", "scheduled", "initiated", "ringing", "in-progress"]); // call still live
const STALE_MS = 10 * 60_000; // ignore records stuck in a live status for longer than this

const cfg = () => ({
  key: process.env.BOLNA_API_KEY,
  agentId: process.env.BOLNA_AGENT_ID,
  adminToken: process.env.ADMIN_TOKEN || "",
});

// ---- http helpers (plain Node res, works on Vercel and locally) ----------
function json(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > 20_000) throw new Error("too large"); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function queryParam(req, name) {
  if (req.query && req.query[name] != null) return String(req.query[name]);
  return new URL(req.url, "http://x").searchParams.get(name);
}

function clientIp(req) {
  const xf = req.headers["x-forwarded-for"];
  return (typeof xf === "string" && xf.split(",")[0].trim()) || req.socket?.remoteAddress || "unknown";
}

function ensureConfig(res) {
  const { key, agentId } = cfg();
  if (!key || !agentId) { json(res, 500, { error: "Server is missing BOLNA_API_KEY / BOLNA_AGENT_ID." }); return false; }
  return true;
}

// ---- domain helpers -----------------------------------------------------
export function normalizeIndianPhone(raw) {
  let d = String(raw || "").replace(/[^\d]/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null;
}

export function istHour() {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date()));
}

const clean = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const maskPhone = (p) => (p ? String(p).slice(0, 5) + "•••••" + String(p).slice(-3) : "");
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s || "");

async function bolna(path, init = {}) {
  const r = await fetch(`https://api.bolna.ai${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${cfg().key}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  return { ok: r.ok, status: r.status, data };
}

// best-effort per-instance limiter (serverless instances don't share memory; the per-number check below is global)
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  const over = arr.length >= max;
  if (!over) arr.push(now);
  hits.set(key, arr);
  return over;
}

export function parseTranscript(t) {
  if (!t || typeof t !== "string") return [];
  const out = [];
  for (const line of t.split("\n")) {
    const m = line.match(/^(assistant|user):\s*(.*)$/);
    if (m) out.push({ role: m[1] === "assistant" ? "agent" : "user", text: m[2].trim() });
    else if (out.length && line.trim()) out[out.length - 1].text += " " + line.trim();
  }
  return out.filter((x) => x.text);
}

export function flattenExtracted(ed) {
  const out = {};
  if (!ed || typeof ed !== "object") return out;
  for (const cat of Object.values(ed)) {
    if (!cat || typeof cat !== "object") continue;
    for (const [k, v] of Object.entries(cat)) {
      if (!v || typeof v !== "object") continue;
      const val = v.objective ?? v.subjective;
      out[k] = val === "" ? null : val;
    }
  }
  return out;
}

function toLead(e) {
  const rd = e.context_details?.recipient_data || {};
  return {
    execution_id: e.id,
    created_at: e.created_at,
    name: rd.student_name || "—",
    course: rd.course || "",
    language: rd.agent_language || "en",
    phone: maskPhone(e.user_number || e.context_details?.recipient_phone_number),
    status: e.status,
    duration: e.conversation_duration ?? null,
    termination_reason: e.termination_reason || null,
    outcome: flattenExtracted(e.extracted_data),
    error: e.error_message || null,
  };
}

// ---- handlers -----------------------------------------------------------
export async function handleDemoCall(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  if (!ensureConfig(res)) return;
  let b;
  try { b = await readJson(req); } catch { return json(res, 400, { error: "Invalid request." }); }

  const name = clean(b.name, 80);
  const phone = normalizeIndianPhone(b.phone);
  const course = COURSES.includes(b.course) ? b.course : DEFAULT_COURSE; // optional: falls back to the default
  const language = Object.hasOwn(LANGUAGES, b.language) ? b.language : "en";

  if (!name) return json(res, 400, { error: "Please enter your name." });
  if (!phone) return json(res, 400, { error: "Please enter a valid Indian mobile number (10 digits, starting 6–9)." });

  const h = istHour();
  if (h < CALL_START_HOUR || h >= CALL_END_HOUR)
    return json(res, 400, { error: `Live demo calls run between ${CALL_START_HOUR}:00 and ${CALL_END_HOUR}:00 IST. Please try again then.` });

  // one live call per number: block only while a previous call to it is still queued/ringing/in progress
  const recent = await bolna(`/v2/agent/${cfg().agentId}/executions?page_size=20&page_number=1`);
  if (recent.ok && Array.isArray(recent.data?.data)) {
    const now = Date.now();
    const live = recent.data.data.some((e) =>
      (e.user_number === phone || e.context_details?.recipient_phone_number === phone) &&
      ACTIVE.has(e.status) && now - new Date(e.created_at).getTime() < STALE_MS);
    if (live) return json(res, 429, { error: "A demo call to this number is already in progress. Try again once it ends." });
  }

  const college = await getCollegeProfile({ name: b.college, website: b.website });

  const r = await bolna("/call", {
    method: "POST",
    body: JSON.stringify({
      agent_id: cfg().agentId,
      recipient_phone_number: phone,
      user_data: {
        student_name: name.split(/\s+/)[0], course, agent_language: language,
        college_name: college.name, college_facts: college.facts,
      },
    }),
  });

  if (!r.ok || !r.data?.execution_id) {
    const msg = r.data?.message || r.data?.error || r.data?.detail || r.data?.raw || `Bolna returned HTTP ${r.status}`;
    const text = typeof msg === "string" ? msg : JSON.stringify(msg);
    console.warn(`[demo-call] failed for ${maskPhone(phone)}: ${text}`);
    return json(res, 502, { error: `Could not place the call: ${text}` });
  }

  console.log(`[demo-call] queued ${r.data.execution_id} → ${maskPhone(phone)} (${course}, ${language}) facts=${college.source}/${college.pages}p`);
  return json(res, 200, { execution_id: r.data.execution_id, status: r.data.status || "queued", college: { name: college.name, source: college.source, pages: college.pages } });
}

async function fetchOwnExecution(id) {
  if (!isUuid(id)) return null;
  const r = await bolna(`/executions/${id}`);
  if (!r.ok || r.data?.agent_id !== cfg().agentId) return null; // only this agent's calls
  return r.data;
}

export async function handleCallStatus(req, res) {
  if (!ensureConfig(res)) return;
  const d = await fetchOwnExecution(queryParam(req, "id"));
  if (!d) return json(res, 404, { error: "Unknown call." });
  const outcome = flattenExtracted(d.extracted_data);
  const done = TERMINAL.has(d.status);
  return json(res, 200, {
    status: d.status,
    done,
    results_ready: done && (Object.keys(outcome).length > 0 || d.status !== "completed"),
    duration: d.conversation_duration ?? null,
    termination_reason: d.termination_reason || null,
    transcript: parseTranscript(d.transcript),
    outcome,
    has_recording: Boolean(d.telephony_data?.recording_url),
    lead: toLead(d),
  });
}

export async function handleRecording(req, res) {
  if (!ensureConfig(res)) return;
  const d = await fetchOwnExecution(queryParam(req, "id"));
  const url = d?.telephony_data?.recording_url;
  if (!url) return json(res, 404, { error: "No recording yet." });
  const r = await fetch(url, { headers: { Authorization: `Bearer ${cfg().key}` } });
  if (!r.ok || !r.body) return json(res, 502, { error: "Recording unavailable." });
  res.statusCode = 200;
  res.setHeader("Content-Type", r.headers.get("content-type") || "audio/mpeg");
  res.setHeader("Cache-Control", "private, max-age=3600");
  Readable.fromWeb(r.body).pipe(res);
}

export async function handleLeads(req, res) {
  if (!ensureConfig(res)) return;
  const { adminToken } = cfg();
  if (adminToken && req.headers["x-admin-token"] !== adminToken) // header only: keeps the key out of URLs and logs
    return json(res, 401, { error: "Unauthorized" });
  const r = await bolna(`/v2/agent/${cfg().agentId}/executions?page_size=50&page_number=1`);
  if (!r.ok) return json(res, 502, { error: "Could not load leads from Bolna." });
  const leads = (r.data?.data || []).map(toLead).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return json(res, 200, { leads, total: r.data?.total ?? leads.length });
}

export async function handleHealth(_req, res) {
  const { key, agentId, adminToken } = cfg();
  return json(res, 200, { ok: Boolean(key && agentId), agent_configured: Boolean(agentId), dashboard_protected: Boolean(adminToken), ist_hour: istHour() });
}

// Hero "Sync Site": fetch a college website and report what the agent will know.
export async function handleSync(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  let b; try { b = await readJson(req); } catch { return json(res, 400, { error: "Invalid request." }); }
  if (!normalizeDomain(b.website)) return json(res, 400, { error: "Enter a website like rvce.edu.in" });
  if (limited(`sync:${clientIp(req)}`, 12, 10 * 60_000)) return json(res, 429, { error: "Too many syncs. Please wait a few minutes." });
  const p = await getCollegeProfile({ name: b.name, website: b.website });
  return json(res, 200, { name: p.name, domain: p.domain, source: p.source, pages: p.pages, facts_count: p.source === "website" ? p.facts.split("\n").length - 1 : p.source === "demo" ? 9 : 0, highlights: p.highlights });
}

// Public, anonymised pipeline for the homepage board (totals + initials only; no names or numbers).
let pipelineCache = { at: 0, body: null };
export async function handlePipeline(_req, res) {
  if (!ensureConfig(res)) return;
  if (pipelineCache.body && Date.now() - pipelineCache.at < 20_000) return json(res, 200, pipelineCache.body);
  const r = await bolna(`/v2/agent/${cfg().agentId}/executions?page_size=50&page_number=1`);
  if (!r.ok) return json(res, 502, { error: "Could not load pipeline." });
  const rows = (r.data?.data || []).map(toLead);
  const o = (l) => l.outcome || {};
  const connected = rows.filter((l) => (l.duration || 0) > 0 && o(l).call_outcome && o(l).call_outcome !== "Unclear");
  const interested = rows.filter((l) => o(l).call_outcome === "Interested" || ["Interested", "Application_Started"].includes(o(l).pipeline_stage));
  const started = rows.filter((l) => o(l).pipeline_stage === "Application_Started");
  const body = {
    updated_at: new Date().toISOString(),
    totals: {
      calls: r.data?.total ?? rows.length,
      connected: connected.length,
      interested: interested.length,
      application_started: started.length,
      links_accepted: rows.filter((l) => o(l).whatsapp_link_accepted === "Yes").length,
      visits_booked: rows.filter((l) => o(l).campus_visit === "Booked").length,
    },
    recent: rows
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .filter((l) => o(l).call_outcome)
      .slice(0, 5)
      .map((l) => ({
        initial: (String(l.name || "?").trim()[0] || "?").toUpperCase() + ".",
        course: l.course || "",
        stage: o(l).pipeline_stage || "Contacted",
        outcome: o(l).call_outcome,
        score: Number(o(l).interest_score) || null,
        link: o(l).whatsapp_link_accepted === "Yes",
        visit: o(l).campus_visit === "Booked",
        at: l.created_at,
      })),
  };
  pipelineCache = { at: Date.now(), body };
  return json(res, 200, body);
}

// ---- Campaigns (admin only): up to 10 contacts → one Bolna batch -------------------------------
const csvCell = (v) => { const s = String(v ?? "").replace(/\r?\n/g, " • "); return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const isAdmin = (req) => { const t = cfg().adminToken; return Boolean(t) && req.headers["x-admin-token"] === t; };

export async function handleCampaign(req, res) {
  if (!ensureConfig(res)) return;
  if (!isAdmin(req)) return json(res, 401, { error: "Unauthorized" });

  if (req.method === "GET") { // batch status
    const id = queryParam(req, "id");
    if (!/^[\w-]{8,64}$/.test(id || "")) return json(res, 400, { error: "Missing batch id." });
    const r = await bolna(`/batches/${id}`);
    if (!r.ok || r.data?.agent_id && r.data.agent_id !== cfg().agentId) return json(res, 404, { error: "Unknown campaign." });
    const d = r.data || {};
    return json(res, 200, { batch_id: id, status: d.status || d.state || null, scheduled_at: d.scheduled_at || null, total: d.valid_contacts ?? d.total_contacts ?? null, execution_status: d.execution_status || null });
  }
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });

  let b; try { b = await readJson(req); } catch { return json(res, 400, { error: "Invalid request." }); }
  const language = Object.hasOwn(LANGUAGES, b.language) ? b.language : "en";
  const seen = new Set(); const contacts = []; const rejected = [];
  for (const c of Array.isArray(b.contacts) ? b.contacts.slice(0, 25) : []) {
    const phone = normalizeIndianPhone(c?.phone); const name = clean(c?.name, 60);
    if (!phone || !name) { rejected.push(clean(c?.raw || `${c?.name || ""} ${c?.phone || ""}`, 60)); continue; }
    if (seen.has(phone)) continue;
    seen.add(phone);
    contacts.push({ phone, name: name.split(/\s+/)[0], course: COURSES.includes(c?.course) ? c.course : DEFAULT_COURSE });
  }
  if (!contacts.length) return json(res, 400, { error: "No valid contacts. Use one per line: Name, 98765 43210", rejected });
  if (contacts.length > 10) return json(res, 400, { error: "Up to 10 contacts per campaign in this demo." });
  const h = istHour();
  if (h < CALL_START_HOUR || h >= CALL_END_HOUR) return json(res, 400, { error: `Campaigns run between ${CALL_START_HOUR}:00 and ${CALL_END_HOUR}:00 IST.` });

  const college = await getCollegeProfile({ name: b.college, website: b.website });
  const header = "contact_number,student_name,course,agent_language,college_name,college_facts";
  const csv = [header, ...contacts.map((c) => [c.phone, c.name, c.course, language, college.name, college.facts].map(csvCell).join(","))].join("\n") + "\n";

  const form = new FormData();
  form.append("agent_id", cfg().agentId);
  form.append("file", new Blob([csv], { type: "text/csv" }), "campaign.csv");
  const cr = await fetch("https://api.bolna.ai/batches", { method: "POST", headers: { Authorization: `Bearer ${cfg().key}` }, body: form });
  const created = await cr.json().catch(() => ({}));
  if (!cr.ok || !created.batch_id) return json(res, 502, { error: `Could not create the campaign: ${created.message || created.detail || created.error || cr.status}` });

  const when = new Date(Date.now() + 90_000).toISOString().replace(/\.\d+Z$/, "+00:00");
  const sf = new FormData(); sf.append("scheduled_at", when);
  const sr = await fetch(`https://api.bolna.ai/batches/${created.batch_id}/schedule`, { method: "POST", headers: { Authorization: `Bearer ${cfg().key}` }, body: sf });
  const sched = await sr.json().catch(() => ({}));
  if (!sr.ok) return json(res, 502, { error: `Campaign created but not scheduled: ${sched.message || sched.detail || sr.status}`, batch_id: created.batch_id });

  console.log(`[campaign] ${created.batch_id}: ${contacts.length} contacts, ${language}, facts=${college.source}, starts ${when}`);
  return json(res, 200, { batch_id: created.batch_id, contacts: contacts.length, rejected, scheduled_at: when, college: college.name, facts: college.source });
}

// Homepage "Real call" player: serves only recordings an admin chose via SHOWCASE_CALLS="en:<execution_id>,hi:<execution_id>".
function showcaseMap() {
  const out = {};
  for (const part of String(process.env.SHOWCASE_CALLS || "").split(",")) {
    const [lang, id] = part.split(":").map((x) => (x || "").trim());
    if (Object.hasOwn(LANGUAGES, lang) && isUuid(id)) out[lang] = id;
  }
  return out;
}
export async function handleShowcase(req, res) {
  if (!ensureConfig(res)) return;
  const map = showcaseMap();
  const lang = queryParam(req, "lang");
  if (!lang) return json(res, 200, { available: Object.keys(map) });
  if (!map[lang]) return json(res, 404, { error: "No showcase recording for this language yet." });
  req.query = { ...(req.query || {}), id: map[lang] };
  return handleRecording(req, res);
}

// "Talk to AdmiVoice": mints a short-lived (~120 s), single-use browser voice session for the product-guide agent.
// The Bolna key stays here; the browser only ever gets the one-call credential.
export async function handleTalkSession(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "POST only" });
  const guide = process.env.BOLNA_GUIDE_AGENT_ID;
  if (!cfg().key || !isUuid(guide)) return json(res, 503, { error: "The voice guide isn't configured yet." });
  let sameSite = false;
  try { sameSite = new URL(req.headers.origin).host === req.headers.host; } catch {}
  if (!sameSite) return json(res, 403, { error: "Start the conversation from the AdmiVoice website." });
  if (limited(`talk:${clientIp(req)}`, 4, 10 * 60_000))
    return json(res, 429, { error: "You've started a few conversations already. Try again in a few minutes." });
  if (limited("talk:all", 40, 60 * 60_000)) return json(res, 429, { error: "Asha is busy right now. Try again shortly." });
  let b = {};
  try { b = await readJson(req); } catch { return json(res, 400, { error: "Bad request." }); }
  const body = { agent_id: guide, user_data: {} };
  if (b.language === "hi") body.agent_data = { language: "hi" };
  const r = await bolna("/web-call/session", { method: "POST", body: JSON.stringify(body) });
  if (!r.ok) {
    console.log("[talk] session mint failed", r.status);
    return json(res, r.status === 429 ? 429 : 502, { error: r.status === 429 ? "All lines are busy. Try again in a minute." : "Couldn't start the voice guide. Try again shortly." });
  }
  return json(res, 200, r.data);
}
