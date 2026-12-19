/* AdmiVoice live demo: form → real Bolna call → live status → transcript + outcome. */
(function () {
  const $ = (id) => document.getElementById(id);
  const form = $("book-demo-form");
  const panel = $("live-call-panel");
  if (!form || !panel) return;

  const LABELS = {
    call_outcome: "Outcome", pipeline_stage: "Pipeline stage", interest_score: "Interest score",
    course_interest: "Course", class12_percentage: "Class 12 %", eligibility: "Eligibility",
    whatsapp_link_accepted: "WhatsApp link", campus_visit: "Campus visit", callback_time: "Callback",
    unanswered_questions: "For counsellor", preferred_language: "Language", sentiment: "Sentiment",
  };
  const STEP_ORDER = ["queued", "ringing", "in-progress", "done"];
  const FAIL_TEXT = {
    "no-answer": "No answer. The call wasn't picked up.",
    busy: "The line was busy.",
    failed: "The call couldn't be connected.",
    error: "The call couldn't be connected.",
    canceled: "The call was cancelled.",
    cancelled: "The call was cancelled.",
    "balance-low": "The Bolna wallet balance is too low to place calls.",
  };

  let pollTimer = null, tickTimer = null, startedAt = 0, executionId = null, misses = 0, collegeName = "the college";

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pretty = (v) => (v == null || v === "" ? "—" : String(v).replace(/_/g, " "));

  function showError(msg) {
    const el = $("demo-error");
    el.textContent = msg; el.classList.toggle("hidden", !msg);
  }

  function setStep(step, failed) {
    const idx = STEP_ORDER.indexOf(step);
    document.querySelectorAll("#lc-steps .lc-step").forEach((li, i) => {
      const bar = li.querySelector("div");
      const active = i <= idx;
      bar.className = "h-1 rounded-full mb-1.5 " + (failed && i === idx ? "bg-[#DC2626]" : active ? "bg-[#7C3AED]" : "bg-slate-200");
      li.style.color = active ? "#0F172A" : "";
    });
  }

  function setHeader(title, sub) { $("lc-title").textContent = title; $("lc-sub").textContent = sub || ""; }

  function stopDot() {
    $("lc-dot").innerHTML = '<span class="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#10B981]"></span>';
  }

  function startTimer() {
    startedAt = Date.now();
    clearInterval(tickTimer);
    tickTimer = setInterval(() => {
      const s = Math.floor((Date.now() - startedAt) / 1000);
      $("lc-timer").textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    }, 1000);
  }

  function openPanel() {
    form.classList.add("hidden");
    panel.classList.remove("hidden");
    $("lc-results").classList.add("hidden");
    $("lc-results").innerHTML = "";
    $("lc-again").classList.add("hidden");
    $("lc-dot").innerHTML = '<span class="absolute inline-flex h-full w-full rounded-full bg-[#7C3AED] opacity-60 animate-ping"></span><span class="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#7C3AED]"></span>';
    setStep("queued");
    panel.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function badge(text, tone) {
    const tones = {
      violet: "bg-[#F3F0FF] text-[#6D28D9] border-[#DDD6FE]",
      green: "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]",
      amber: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
      slate: "bg-slate-50 text-[#334155] border-slate-200",
      red: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]",
    };
    return `<span class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[12px] font-medium ${tones[tone] || tones.slate}">${esc(pretty(text))}</span>`;
  }

  function toneFor(key, v) {
    const s = String(v || "");
    if (/^(Interested|Eligible|Yes|Booked|Positive|Application_Started)$/.test(s)) return "green";
    if (/^(Not_Interested|Not_Eligible|No|Negative|Do_Not_Call|Wrong_Number)$/.test(s)) return "red";
    if (/^(Callback_Requested|Declined_Or_Undecided|Escalate_To_Human)$/.test(s)) return "amber";
    return key === "pipeline_stage" ? "violet" : "slate";
  }

  function renderResults(data) {
    const o = data.outcome || {};
    const score = Math.max(0, Math.min(100, Number(o.interest_score) || 0));
    const rows = ["call_outcome", "eligibility", "class12_percentage", "course_interest", "whatsapp_link_accepted", "campus_visit", "callback_time", "preferred_language", "sentiment"]
      .filter((k) => k in o)
      .map((k) => `<div class="flex items-center justify-between gap-3 py-2 border-b border-slate-900/[0.06] last:border-0">
          <span class="text-[12.5px] text-[#64748B]">${LABELS[k]}</span>
          ${["class12_percentage", "course_interest", "callback_time"].includes(k)
            ? `<span class="text-[13px] font-medium text-[#0F172A] text-right">${esc(pretty(o[k]))}${k === "class12_percentage" && o[k] ? "%" : ""}</span>`
            : badge(o[k], toneFor(k, o[k]))}
        </div>`).join("");

    const transcript = (data.transcript || []).map((t) => t.role === "agent"
      ? `<div class="flex"><div class="max-w-[85%] bg-[#F3F0FF] text-[#1E1B4B] rounded-2xl rounded-tl-md px-3.5 py-2 text-[13px] leading-relaxed"><span class="block text-[10.5px] font-semibold text-[#7C3AED] mb-0.5">Asha (AI)</span>${esc(t.text)}</div></div>`
      : `<div class="flex justify-end"><div class="max-w-[85%] bg-[#0F172A] text-white rounded-2xl rounded-tr-md px-3.5 py-2 text-[13px] leading-relaxed">${esc(t.text)}</div></div>`).join("");

    const hasOutcome = Object.keys(o).length > 0;
    $("lc-results").innerHTML = `
      ${hasOutcome ? `
      <div class="rounded-2xl border border-slate-900/[0.08] bg-[#FAF9F6] p-4">
        <div class="flex items-center justify-between gap-3">
          <div>
            <div class="text-[11px] font-semibold tracking-[0.1em] uppercase text-[#64748B]">Pipeline stage</div>
            <div class="mt-1">${badge(o.pipeline_stage, "violet")}</div>
          </div>
          <div class="text-right">
            <div class="text-[11px] font-semibold tracking-[0.1em] uppercase text-[#64748B]">Interest</div>
            <div class="font-display text-[26px] font-bold text-[#0F172A] leading-none mt-1">${score}<span class="text-[14px] text-[#94A3B8]">/100</span></div>
          </div>
        </div>
        <div class="mt-3 h-2 rounded-full bg-slate-200 overflow-hidden"><div class="h-full rounded-full bg-gradient-to-r from-[#7C3AED] to-[#0D9488]" style="width:${score}%"></div></div>
        <div class="mt-3">${rows}</div>
        ${o.unanswered_questions ? `<div class="mt-3 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 text-[12.5px] text-[#92400E]"><b>For a counsellor:</b> ${esc(o.unanswered_questions)}</div>` : ""}
      </div>` : ""}
      ${data.has_recording ? `<div><div class="text-[11px] font-semibold tracking-[0.1em] uppercase text-[#64748B] mb-2">Recording</div><audio controls preload="none" class="w-full" src="/api/calls/${encodeURIComponent(executionId)}/recording"></audio></div>` : ""}
      ${transcript ? `<div><div class="text-[11px] font-semibold tracking-[0.1em] uppercase text-[#64748B] mb-2">Transcript</div><div class="space-y-2 max-h-[360px] overflow-y-auto pr-1">${transcript}</div></div>` : ""}`;
    $("lc-results").classList.remove("hidden");
  }

  function finish() {
    clearInterval(pollTimer); clearInterval(tickTimer);
    stopDot();
    $("lc-again").classList.remove("hidden");
  }

  async function poll() {
    if (!executionId) return;
    let data;
    try {
      const r = await fetch(`/api/calls/${encodeURIComponent(executionId)}`);
      data = await r.json();
      if (!r.ok) throw new Error(data.error || "status error");
      misses = 0;
    } catch (e) {
      if (++misses > 10) { setHeader("Lost track of the call", "Check the dashboard for the result."); finish(); }
      return;
    }

    const st = data.status;
    if (st === "queued" || st === "initiated" || st === "scheduled") { setStep("queued"); setHeader("Placing your call…", "Keep your phone close."); }
    else if (st === "ringing") { setStep("ringing"); setHeader("Your phone is ringing 📞", "Pick up. Asha from " + collegeName + " is calling."); }
    else if (st === "in-progress") { setStep("in-progress"); setHeader("You're talking to Asha", "Try asking about hostel fees, placements, or switch to Hindi."); }
    else if (st === "call-disconnected") { setStep("done"); setHeader("Call ended. Analysing the conversation…", "Extracting outcome, eligibility and next steps."); }

    if (FAIL_TEXT[st]) {
      setStep(st === "no-answer" || st === "busy" ? "ringing" : "queued", true);
      setHeader(FAIL_TEXT[st], "You can try again in a couple of minutes.");
      finish(); return;
    }
    if (data.done && data.results_ready) {
      setStep("done");
      const mins = data.duration ? ` · ${Math.floor(data.duration / 60)}m ${Math.round(data.duration % 60)}s` : "";
      setHeader("Call complete ✓", `Here's what the AI captured for the admissions team${mins}.`);
      if (data.duration) $("lc-timer").textContent = Math.floor(data.duration / 60) + ":" + String(Math.round(data.duration % 60)).padStart(2, "0");
      renderResults(data);
      finish();
    }
  }

  function track(id) {
    executionId = id; misses = 0;
    openPanel(); startTimer();
    clearInterval(pollTimer);
    poll();
    pollTimer = setInterval(poll, 2500);
  }

  // Shared by the demo form and the WebConnect "Call me" widget: places a real call and shows the live panel.
  async function placeCall(body, onProgress) {
    const site = String(body.website || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "");
    // a different college typed with the Meridian website still pre-filled: don't use Meridian's facts for it
    if (body.college && !/meridian/i.test(body.college) && site.startsWith("meridian.ac.in")) body.website = "";
    const readingSite = body.website && !site.startsWith("meridian.ac.in");
    if (onProgress) onProgress(readingSite ? "Reading " + site.split("/")[0] + " for your call…" : "Placing your call…");
    const r = await fetch("/api/demo-call", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || "Could not place the call.");
    history.replaceState(null, "", `?call=${encodeURIComponent(data.execution_id)}#demo`);
    collegeName = (data.college && data.college.name) || body.college || "the college";
    track(data.execution_id);
    // the phone is about to ring: tell the browser voice guide to hang up
    window.dispatchEvent(new CustomEvent("admivoice:quiet", { detail: { reason: "call-placed" } }));
    return data;
  }
  window.AdmivoiceLive = { placeCall };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");
    const btn = form.querySelector('button[type="submit"]');
    const label = $("demo-submit-label");
    const val = (id) => ($(id) ? $(id).value : "");
    const body = {
      college: val("demo-college"), name: val("demo-name"), role: val("demo-role"), email: val("demo-email"),
      phone: val("demo-phone"), city: val("demo-city"), website: val("demo-website"), volume: val("demo-volume"),
      interest: val("demo-interest"), notes: val("demo-notes"), course: val("demo-course"), language: val("demo-language"),
    };
    btn.disabled = true; btn.classList.add("opacity-70");
    try {
      await placeCall(body, (t) => { label.textContent = t; });
    } catch (err) {
      showError(err.message);
    } finally {
      btn.disabled = false; btn.classList.remove("opacity-70"); label.textContent = "Book a demo & get a live AI call";
    }
  });

  $("lc-again").addEventListener("click", () => {
    clearInterval(pollTimer); clearInterval(tickTimer);
    executionId = null;
    history.replaceState(null, "", location.pathname + "#demo");
    panel.classList.add("hidden");
    form.classList.remove("hidden");
    $("lc-timer").textContent = "0:00";
  });

  // Deep link: /?call=<execution_id>#demo re-opens a call's live status/results
  const deep = new URLSearchParams(location.search).get("call");
  if (deep) track(deep);
})();
