# AdmiVoice demo app

Website + live Bolna voice-agent demo. A visitor fills the "Book a demo" form, the server places a real call
from the Bolna agent, and the page shows live status (placing, ringing, on call, results). After the call it
shows the transcript, recording and the extracted admissions outcome. Every call appears in `/dashboard`.

## Run locally
```bash
cd app
cp .env.example .env   # set BOLNA_API_KEY and BOLNA_AGENT_ID
npm start              # http://localhost:3000   ·   dashboard: http://localhost:3000/dashboard
```
Zero npm dependencies (Node 18+). `server.js` mirrors the Vercel routing, so local and production run the same code.

## Deploy (Vercel)
- Project root directory: `app` (no build step; static files in `public/`, functions in `api/`).
- Environment variables: `BOLNA_API_KEY`, `BOLNA_AGENT_ID`, `ADMIN_TOKEN` (protects the dashboard data:
  open `/dashboard` and enter it in the sign-in box).

## How it fits together
| Piece | File |
|---|---|
| Website + demo form (Course, Call language) + live-call panel | `public/index.html` |
| Form submit → `/api/demo-call`, polls `/api/calls/:id`, renders results | `public/admivoice-live.js` |
| Admissions dashboard (KPIs, pipeline stages, leads, transcript drawer) | `public/dashboard.html` |
| Shared server logic (validation, Bolna API, rate limits) | `lib/core.js` |
| Vercel functions (thin wrappers) | `api/*.js` + rewrites in `vercel.json` |

Stateless by design: leads are read back from Bolna's execution history for the agent, so there is no
database to run. Bolna call payload: `user_data = { student_name, course, agent_language }`.

## Guards
- Indian mobiles only (`+91`, 10 digits starting 6-9); calls only 9:00-20:00 IST (matches the agent's guardrails).
- One call per number per 2 minutes (checked against Bolna history); 5 calls per 10 minutes per IP (best effort).
- Status and recording endpoints only serve calls made by this agent. The API key never reaches the browser.
