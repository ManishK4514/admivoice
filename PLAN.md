# AdmiVoice on Bolna — build plan

Source spec: `~/Downloads/admivoice_live_production_website (3).html`

## How the spec maps to Bolna

| Spec feature | Bolna building block |
|---|---|
| Admissions Outreach, Fee Reminders, Campus Visits | Outbound agents (`create_agent`) |
| 6 languages (EN, HI, TE, TA, KN, MR), barge-in | One agent, Sarvam ASR + TTS, language switching "requested or auto detected" |
| "WhatsApp link sent", "visit booked" mid-call | Custom function calls → our HTTPS service → WhatsApp provider |
| 8-stage pipeline, interest %, fee commitments | Dispositions / extraction categories → webhook → our DB |
| "Answers only from verified website" | Knowledge base (`create_knowledgebase`, URL scrape) + strict prompt rules |
| WebConnect "Talk Now" / inbound enquiries | Inbound agent (`setup_inbound_agent`) + KB |
| CSV lead lists, retries, WhatsApp fallback | `create_batch` / workflow campaigns |

## Phases

**Phase 0: Connect (you)**
1. Sign up at https://platform.bolna.ai ($5 free credit).
2. Developers → API Keys → create key (`bn-...`).
3. Add the MCP server in a normal terminal (see README section below), then restart Claude Code with `claude --continue`.
4. Verify: ask "List my Bolna agents".

**Phase 1: MVP outbound admissions agent (built through MCP)**
- Create agent from `agents/admissions-outreach.md` (prompt + welcome message).
- Sarvam voices, language switching on, short responses for barge-in.
- Dispositions from `dispositions/admissions-outreach.json`.
- Test call to your own phone, read transcript, iterate.

**Phase 2: Real actions mid-call**
- Small FastAPI service: `send_whatsapp_link`, `book_campus_visit`, `schedule_counsellor_callback`.
- Needs: a WhatsApp Business API provider (Meta Cloud API, Gupshup, Interakt, WATI…) and a public HTTPS URL.
- Register these as custom functions on the agent.

**Phase 3: More agents**
- Fee Reminder agent (promise-to-pay date, UPI link, escalation).
- Alumni engagement (optional).

**Phase 4: Campaigns + telephony for India**
- Indian caller ID via Plivo / Exotel / Vobiz / SIP trunk.
- Check TRAI rules with the telephony provider: promotional vs service call number series, DND scrubbing, calling hours.
- Batch CSV calling, retries, WhatsApp fallback via workflows.

**Phase 5: Inbound + WebConnect**
- KB from the real college website URL.
- Inbound number routed to the agent; website voice widget.

**Phase 6: Pipeline + reporting**
- Post-call webhook → DB (or Google Sheet) → 8-stage pipeline dashboard.

## Notes / open items
- `meridian.ac.in` and its facts are fictional demo data from the spec. Swap in a real college before going live.
- Spec dates are stale: "applications close 30 June 2026" has already passed (today is Dec 2026). Facts file uses 2027 placeholders.

## Connect command (Phase 0, step 3)
Run in your own terminal, not inside Claude, so the key stays out of the chat transcript:

```bash
claude mcp add --transport http bolna https://mcp.bolna.ai/api/mcp \
  --header "Authorization: Bearer bn-YOUR_KEY" \
  --scope user
```
