// College profiles for the voice agent: built-in Meridian demo facts, or live facts fetched from a college's
// own website (homepage + a few admissions/fees/courses/placements pages). Output feeds {{college_facts}}.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const DEFAULT_COLLEGE = "Meridian Institute of Technology";

const MERIDIAN_FACTS = `- Demo college (fictional): Meridian Institute of Technology, meridian.ac.in.
- Courses: B.Tech in CSE, AI and Data Science, ECE and ISE; BCA; MBA, including MBA Finance.
- B.Tech eligibility: 60% in Class 12 with Physics, Chemistry and Maths, or a valid JEE, KCET or EAPCET rank.
- MBA eligibility: 55% in graduation.
- Deadlines: Early Bird applications close on 30 June 2027. Campus counselling begins on 8 July 2027.
- B.Tech tuition: one lakh forty-five thousand rupees per year. BCA and MBA fees: not listed.
- Hostel, per year, mess included: AC twin-sharing one lakh fifteen thousand rupees; non-AC twin-sharing eighty-eight thousand rupees.
- Placements last season: 94% placed, average package 9.4 LPA, highest 38 LPA.
- Scholarships: merit scholarships of up to 50%. The amount depends on merit review.
- Campus tour: every Saturday at 11 AM; the gate pass is sent on WhatsApp.`;

const NO_FACTS = `- No verified details could be fetched from the college's website for this demo.
- For any specific question (fees, cut-offs, deadlines, placements, hostel), say an admissions counsellor will call back with the exact details.`;

const LINK_HINT = /(admission|fee|tuition|course|program|programme|ug|b-?tech|engineering|placement|hostel|scholarship|eligib|prospectus|apply)/i;
const FACT_HINT = /(₹|rs\.?\s?\d|inr|lakh|lac\b|fee|tuition|hostel|placement|package|lpa|ctc|recruit|eligib|admission|deadline|last date|apply|b\.?\s?tech|m\.?\s?tech|mba|bca|bba|b\.?sc|course|programme|program|branch|specialis|specializ|scholarship|cut-?off|jee|kcet|comedk|eapcet|mht-?cet|cet\b|naac|nirf|nba|accredit|ranked|established|founded|affiliated|autonomous|university|intake|seats|campus|acre)/i;
const JUNK = /(cookie|javascript|copyright|all rights reserved|privacy policy|login|sign in|subscribe|follow us|©)/i;

const cache = new Map(); // domain -> { at, profile }
const CACHE_MS = 30 * 60_000;

export function normalizeDomain(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#\s]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) && s.length <= 100 ? s : null;
}

const isMeridian = (domain, name) => (!domain || domain === "meridian.ac.in") && (!name || /meridian/i.test(name));

function privateIp(ip) {
  if (isIP(ip) === 6) return /^(::1|::|fc|fd|fe80|::ffff:(127|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))\.)/i.test(ip);
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

const sameSite = (a, b) => { a = a.replace(/^www\./, ""); b = b.replace(/^www\./, ""); return a === b || a.endsWith("." + b) || b.endsWith("." + a); };

async function publicHost(hostname) {
  if (isIP(hostname)) return false; // names only, never raw IPs
  const addrs = await lookup(hostname, { all: true }).catch(() => []);
  return addrs.length > 0 && !addrs.some((a) => privateIp(a.address)); // SSRF guard
}

async function safeFetchText(url, timeoutMs = 4500) {
  const origin = new URL(url).hostname;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let u = new URL(url);
    for (let hop = 0; hop < 4; hop++) { // follow redirects by hand so every hop is checked
      if (!/^https?:$/.test(u.protocol) || (u.port && !["80", "443"].includes(u.port))) return null;
      if (!sameSite(u.hostname, origin) || !(await publicHost(u.hostname))) return null;
      const r = await fetch(u, { signal: ctrl.signal, redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (compatible; AdmivoiceDemoBot/1.0)", Accept: "text/html" } });
      if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { u = new URL(r.headers.get("location"), u); continue; }
      if (!r.ok || !/text\/html|xhtml/i.test(r.headers.get("content-type") || "")) return null;
      const buf = await r.arrayBuffer();
      return { html: new TextDecoder().decode(buf.slice(0, 1_500_000)), url: u.href };
    }
    return null;
  } catch { return null; } finally { clearTimeout(t); }
}

const decode = (s) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#8377;|&#x20b9;/gi, "₹").replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&ndash;|&mdash;/g, "-").replace(/&[a-z]+;|&#\d+;/gi, " ");

function textLines(html) {
  const body = html.replace(/<(script|style|noscript|svg|head|nav|footer|form|iframe)[\s\S]*?<\/\1>/gi, " ");
  return decode(body.replace(/<(br|p|div|li|tr|h[1-6]|section|article|td|th)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " "))
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
}

function siteName(html) {
  const og = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{3,90})/i)?.[1];
  const title = html.match(/<title[^>]*>([^<]{3,160})<\/title>/i)?.[1];
  const raw = decode(og || (title || "").split(/\s[|\-–—:]\s/)[0] || "").trim();
  const name = raw.replace(/^welcome to\s+/i, "").replace(/\s+(main|home|homepage|official( web)?site)$/i, "").trim();
  return name && !/^(home|welcome)$/i.test(name) ? name.slice(0, 90) : null;
}

function pickLinks(html, base) {
  const host = new URL(base).hostname;
  const out = new Map();
  for (const m of html.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    let u; try { u = new URL(m[1], base); } catch { continue; }
    if (u.hostname !== host || !/^https?:$/.test(u.protocol) || /\.(pdf|jpg|png|zip|docx?)$/i.test(u.pathname)) continue;
    const label = m[2].replace(/<[^>]+>/g, " ") + " " + u.pathname;
    if (LINK_HINT.test(label)) out.set(u.href.split("#")[0], (out.get(u.href) || 0) + (/(fee|admission|placement)/i.test(label) ? 2 : 1));
  }
  return [...out.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([u]) => u);
}

async function scrape(domain) {
  const home = (await safeFetchText(`https://${domain}/`)) || (await safeFetchText(`https://www.${domain}/`)) || (await safeFetchText(`http://${domain}/`));
  if (!home) return { name: null, pages: 0, lines: [] };
  const links = pickLinks(home.html, home.url);
  const pages = [home, ...(await Promise.all(links.map((l) => safeFetchText(l, 4000)))).filter(Boolean)];
  const seen = new Set(); const lines = [];
  for (const p of pages) for (const l of textLines(p.html)) {
    if (l.length < 25 || l.length > 280 || JUNK.test(l) || !FACT_HINT.test(l)) continue;
    const key = l.toLowerCase().slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key); lines.push(l);
  }
  // prefer lines with concrete numbers (fees, packages, dates, percentages)
  lines.sort((a, b) => Number(/\d/.test(b)) - Number(/\d/.test(a)));
  return { name: siteName(home.html), pages: pages.length, lines };
}

/** Returns { name, domain, source, pages, facts, highlights } — never throws. */
export async function getCollegeProfile({ name, website } = {}) {
  const domain = normalizeDomain(website);
  const cleanName = String(name || "").trim().slice(0, 90);
  if (isMeridian(domain, cleanName)) {
    return { name: DEFAULT_COLLEGE, domain: "meridian.ac.in", source: "demo", pages: 0, facts: MERIDIAN_FACTS, highlights: MERIDIAN_FACTS.split("\n").slice(1, 5).map((l) => l.slice(2)) };
  }
  if (!domain) return { name: cleanName || DEFAULT_COLLEGE, domain: null, source: "none", pages: 0, facts: NO_FACTS, highlights: [] };

  let hit = cache.get(domain);
  if (!hit || Date.now() - hit.at > CACHE_MS) {
    const s = await scrape(domain).catch(() => ({ name: null, pages: 0, lines: [] }));
    hit = { at: Date.now(), s }; cache.set(domain, hit);
  }
  const { s } = hit;
  const collegeName = cleanName || s.name || domain;
  let facts = NO_FACTS, total = 0; const kept = [];
  for (const l of s.lines) { if (total + l.length > 3200) break; kept.push(l); total += l.length + 3; }
  if (kept.length >= 3) {
    facts = `- Source: the college's official website ${domain}, fetched today. Quote only what is written below; if a detail is unclear or missing, a counsellor will confirm.\n` + kept.map((l) => `- ${l}`).join("\n");
  }
  return { name: collegeName, domain, source: kept.length >= 3 ? "website" : "none", pages: s.pages, facts, highlights: kept.slice(0, 6) };
}
