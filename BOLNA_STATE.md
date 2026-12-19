# Live Bolna resources (AdmiVoice)

| What | ID / value |
|---|---|
| Agent: AdmiVoice - Admissions Outreach | `f4ff4407-00b6-4a5f-bf70-50b2894b93b5` |
| Extraction category: Admissions_Outcome (gpt-4.1-mini, skips voicemail) | `4cf52b24-27b0-4612-8aae-6906b53dc8ff` |
| Phone numbers | none yet (trial uses Bolna shared +91 number; only OTP-verified numbers can be called) |

## Agent config (as created 2026-12-19)
- Languages: en (default) + hi, switching = requested_or_auto_detected
- STT: sarvam saaras:v4 (8 kHz linear16, endpointing 500 ms) · TTS: sarvam bulbul:v4-flash, voice Ritu (Edtech) `ritu_en_edtech` / `ritu_hi_edtech`
- LLM: openai gpt-4.1-mini, temp 0.2, max_tokens 150
- Variables: `{{student_name}}`, `{{course}}` (pass via user_data / CSV columns; `agent_language` picks start language)
- Calls only 09:00–20:00 recipient time; max 300 s; hangs up after 15 s silence; "still there?" after 12 s; voicemail detection on
- Source of truth for prompts: `agents/prompts/*.md`, full payload shape: `agents/admissions-outreach.agent.json`

## Dispositions (12) in Admissions_Outcome
call_outcome, pipeline_stage, interest_score, course_interest, class12_percentage, eligibility,
whatsapp_link_accepted, campus_visit, callback_time, unanswered_questions, preferred_language, sentiment

## Updating the agent
The MCP `update_agent` only patches top-level fields (name, welcome message, prompts, webhook). It **silently ignores** `tasks`
(transcriber, LLM, synthesizer, task_config, multilingual_config). For those, edit `agents/admissions-outreach.agent.json`
and/or `agents/prompts/*.md`, then run:

    python3 -I scripts/push_agent.py . f4ff4407-00b6-4a5f-bf70-50b2894b93b5 --dry-run   # check
    python3 -I scripts/push_agent.py . f4ff4407-00b6-4a5f-bf70-50b2894b93b5             # PUT /v2/agent

(Reads the Bolna key from ~/.claude.json; dispositions are not affected by the PUT.)

## Change log
- 2026-12-19 v1 created. First test call: ASR returned speech 23 s late (transcriber sampling_rate was 16000 on 8 kHz Plivo audio).
- 2026-12-19 fix: sampling_rate 8000, endpointing 250→500, user-online check 8→12 s.

## Demo web app (app/)
- `cd app && npm start` → http://localhost:3000 (form → real call → live status → transcript/outcome), /dashboard for leads.
- `.env` holds BOLNA_API_KEY + BOLNA_AGENT_ID (+ optional ADMIN_TOKEN), chmod 600, gitignored.
- Stateless: leads/dashboard come from Bolna's `/v2/agent/{id}/executions`, so it deploys to Vercel as-is (root dir `app`).

## Deployment
- GitHub (private): https://github.com/ManishK4514/admivoice (branch `main`, pushes auto-deploy)
- Vercel project `admivoice` (scope manishk4514s-projects), root directory `app`, Node 22.x
- Live: https://admivoice-olive.vercel.app  ·  dashboard: /dashboard (sign in with ADMIN_TOKEN from app/.env)
- Vercel env (production, secret): BOLNA_API_KEY, BOLNA_AGENT_ID, ADMIN_TOKEN

## Change log (cont.)
- 2026-12-19: Test call 2 (90f0e45e…, 144 s): hearing fixed — ASR end→user end 100–325 ms (was 23 s), LLM TTFT ~0.4 s.
  Prompt fixes pushed: no course re-confirmation, one question per turn, accept short yes/okay, <25 words/turn,
  short recap, link promise reworded ("admissions team will send it on WhatsApp shortly").
- 2026-12-19: Built app/ (website + live demo form + dashboard), zero dependencies.
- 2026-12-19: Deployed to Vercel (stateless, Bolna executions as lead store); dashboard sign-in with header-only key.
- 2026-12-19: Call abec6509 (tharun) felt laggy and ignored short interruptions. Fix: incremental_delay 900→400, synth buffer 250→100, Sarvam delay medium→low, endpointing 300, words_for_interruption 2→1.
- 2026-12-19: Hindi call d0ada8aa: agent cut caller off mid-number ("60… 7%" → 60.7) and stopped at background noise. Fix: Sarvam delay back to medium, incremental_delay 650, words_for_interruption back to 2, noise_cancellation_level 85; prompt: repeat numbers back, WhatsApp/tour in separate turns.
- 2026-12-19: Dynamic college. Agent variables now {{student_name}}, {{course}}, {{college_name}}, {{college_facts}} (always pass all four). app/lib/college.js fetches live facts from the college website (Meridian = built-in demo facts). Hero Sync Site is real (/api/sync).

## 2026-12-19 — "Talk to AdmiVoice" browser voice guide
- New agent `c0e58680-e477-4148-9485-d7caff54ad5a` "AdmiVoice - Product Guide (web)": same Sarvam STT/TTS + timing as Asha, product-guide prompts (`agents/prompts/product-guide.*.md`), 4-min cap, no calling hours, no extractions. Push with `python3 -I scripts/push_agent.py . c0e58680-e477-4148-9485-d7caff54ad5a --agent=product-guide`.
- Bolna Web Call SDK v3.2.0 (CDN) on the homepage hero (`public/admivoice-talk.js`). `/api/talk-session` mints a ~120 s single-use session (same-origin only, 4 per IP / 10 min, 40 / hour per instance). Env `BOLNA_GUIDE_AGENT_ID`.
- Guide conversations live in Bolna Call History under the guide agent; the admissions dashboard/pipeline only read the outreach agent.

## 2026-12-19 — Tharun call 486bf516 fixes (78% → 78.88, fee question deflected)
- Cause: STT split "78… eight percent" into "78." + "88%"; the fee question arrived as "Can you let me know the admit?" + "T." (turn ended mid-question). Facts did contain B.Tech tuition.
- Outreach agent: STT Sarvam → Bolna Syl (`bolna_config` vad 0.55, end-of-turn silence 600 ms), incremental_delay 650 → 400.
- Both agents: GPT-4.1 mini → gpt-5.4-mini (temperature 1 required, reasoning_effort none, verbosity low). Clears the 31 Dec 2026 deprecation.
- Prompts (en/hi): confirm numbers as a question and re-ask when a number looks split; ask to clarify unclear/cut-off questions instead of the counsellor fallback; answer fee questions from the fee lines.
- Rollback: pre-change configs in the session scratchpad backups; Bolna also keeps agent versions.
