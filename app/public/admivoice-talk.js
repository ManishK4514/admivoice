/* "Talk to AdmiVoice" — live browser voice conversation with the product-guide agent (Bolna Web Call SDK).
   The server mints a single-use session at /api/talk-session; no API key ever reaches the page. */
(function () {
  const root = document.getElementById('talk-admivoice');
  if (!root) return;

  const style = document.createElement('style');
  style.textContent = `
  .tav-wrap{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px}
  .tav-pill{display:inline-flex;align-items:center;gap:14px;background:#fff;border:1px solid rgba(15,23,42,.12);border-radius:999px;padding:7px 22px 7px 7px;box-shadow:0 6px 24px -10px rgba(76,29,149,.35);cursor:pointer;text-align:left;transition:box-shadow .2s,border-color .2s,transform .12s}
  .tav-pill:hover{border-color:#C4B5FD;box-shadow:0 10px 30px -10px rgba(76,29,149,.45)}
  .tav-pill:active{transform:scale(.98)}
  .tav-pill:focus-visible{outline:2px solid #7C3AED;outline-offset:3px}
  .tav-mic{position:relative;width:46px;height:46px;border-radius:999px;display:flex;align-items:center;justify-content:center;flex-shrink:0;
    background:conic-gradient(from 200deg,#7C3AED,#0D9488,#F59E0B,#EC4899,#7C3AED);padding:3px}
  .tav-mic-inner{width:100%;height:100%;border-radius:999px;background:#0F172A;color:#fff;display:flex;align-items:center;justify-content:center;transition:background .2s}
  .tav-ring{position:absolute;inset:-5px;border-radius:999px;border:2px solid rgba(124,58,237,.35);transform:scale(1);transition:transform .1s linear,opacity .2s;opacity:0;pointer-events:none}
  .tav-pill.is-idle .tav-ring{opacity:1;animation:tav-pulse 2.4s ease-out infinite}
  .tav-pill.is-live .tav-ring{opacity:1;border-color:rgba(13,148,136,.55)}
  .tav-pill.is-live .tav-mic-inner{background:#0D9488}
  .tav-pill.is-busy .tav-mic-inner{background:#475569}
  @keyframes tav-pulse{0%{transform:scale(.95);opacity:.9}70%{transform:scale(1.25);opacity:0}100%{opacity:0}}
  .tav-title{display:block;font-size:15px;font-weight:600;color:#0F172A;line-height:1.2}
  .tav-sub{display:block;font-size:12.5px;color:#475569;margin-top:2px}
  .tav-lang{display:inline-flex;background:#F3F1EB;border:1px solid rgba(15,23,42,.08);border-radius:999px;padding:3px}
  .tav-lang button{font-size:12px;font-weight:500;color:#475569;border-radius:999px;padding:4px 11px;cursor:pointer;background:transparent;border:0}
  .tav-lang button[aria-pressed="true"]{background:#fff;color:#4C1D95;box-shadow:0 1px 3px rgba(15,23,42,.12)}
  .tav-lang button:disabled{cursor:default;opacity:.55}
  .tav-live{margin-top:12px;max-width:520px;background:#fff;border:1px solid rgba(15,23,42,.08);border-radius:16px;padding:12px 14px;box-shadow:0 4px 18px -12px rgba(15,23,42,.3)}
  .tav-line{font-size:13px;line-height:1.45;color:#334155;margin:3px 0}
  .tav-line b{font-weight:600;color:#0F172A}
  .tav-line.is-asha b{color:#6D28D9}
  .tav-row{display:flex;justify-content:space-between;align-items:center;margin-top:8px;gap:10px}
  .tav-hint{font-size:11.5px;color:#64748B}
  .tav-mute{font-size:12px;font-weight:500;border:1px solid rgba(15,23,42,.15);border-radius:999px;padding:3px 12px;background:#fff;color:#0F172A;cursor:pointer}
  .tav-msg{font-size:12.5px;color:#B91C1C;margin-top:8px}
  @media (prefers-reduced-motion:reduce){.tav-pill.is-idle .tav-ring{animation:none}.tav-ring{transition:none}}
  `;
  document.head.appendChild(style);

  const micSvg = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="22"/></svg>';
  const stopSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

  root.innerHTML =
    '<div class="tav-wrap">' +
      '<button type="button" id="tav-btn" class="tav-pill is-idle">' +
        '<span class="tav-mic"><span class="tav-ring" id="tav-ring"></span><span class="tav-mic-inner" id="tav-icon">' + micSvg + '</span></span>' +
        '<span><span class="tav-title" id="tav-title">Talk to AdmiVoice</span>' +
        '<span class="tav-sub" id="tav-sub">Ask anything about the product, right in your browser</span></span>' +
      '</button>' +
      '<div class="tav-lang" role="group" aria-label="Conversation language">' +
        '<button type="button" data-lang="en" aria-pressed="true">English</button>' +
        '<button type="button" data-lang="hi" aria-pressed="false">हिंदी</button>' +
      '</div>' +
    '</div>' +
    '<div class="tav-live" id="tav-live" hidden>' +
      '<div id="tav-lines" aria-live="polite"></div>' +
      '<div class="tav-row"><span class="tav-hint" id="tav-hint">Speak naturally. Interrupt Asha any time.</span>' +
      '<button type="button" class="tav-mute" id="tav-mute">Mute</button></div>' +
    '</div>' +
    '<div class="tav-msg" id="tav-msg" hidden></div>';

  const $ = (id) => document.getElementById(id);
  const btn = $('tav-btn'), title = $('tav-title'), sub = $('tav-sub'), icon = $('tav-icon'), ring = $('tav-ring');
  const live = $('tav-live'), lines = $('tav-lines'), muteBtn = $('tav-mute'), msg = $('tav-msg');
  const langBtns = Array.from(root.querySelectorAll('.tav-lang button'));
  let lang = 'en', call = null, state = 'idle', serverError = '';

  langBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      if (state !== 'idle' && state !== 'ended') return;
      lang = b.dataset.lang;
      langBtns.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    });
  });

  function showError(text) { msg.textContent = text; msg.hidden = !text; }

  function render(s) {
    state = s;
    const busy = s === 'connecting' || s === 'ringing';
    btn.classList.toggle('is-idle', s === 'idle' || s === 'ended');
    btn.classList.toggle('is-live', s === 'active');
    btn.classList.toggle('is-busy', busy);
    langBtns.forEach(function (b) { b.disabled = !(s === 'idle' || s === 'ended'); });
    icon.innerHTML = (s === 'active' || busy) ? stopSvg : micSvg;
    if (s === 'connecting') { title.textContent = 'Connecting…'; sub.textContent = 'Allow the microphone if your browser asks'; }
    else if (s === 'ringing') { title.textContent = 'Connecting to Asha…'; sub.textContent = 'Tap to cancel'; }
    else if (s === 'active') { title.textContent = 'Listening · tap to end'; sub.textContent = lang === 'hi' ? 'हिंदी या English में बोलिए' : 'Speak in English or Hindi'; }
    else if (s === 'ended') { title.textContent = 'Talk to AdmiVoice'; sub.textContent = 'Conversation ended · tap to talk again'; ring.style.transform = ''; }
    else { title.textContent = 'Talk to AdmiVoice'; sub.textContent = 'Ask anything about the product, right in your browser'; }
    if (s === 'active' || busy) live.hidden = false;
  }

  function drawTranscript() {
    if (!call) return;
    const t = call.getTranscript().filter(function (l) { return l.text; }).slice(-4);
    lines.replaceChildren.apply(lines, t.map(function (l) {
      const p = document.createElement('div');
      p.className = 'tav-line' + (l.role === 'assistant' ? ' is-asha' : '');
      const who = document.createElement('b');
      who.textContent = l.role === 'assistant' ? 'Asha: ' : 'You: ';
      p.appendChild(who);
      p.appendChild(document.createTextNode(l.text));
      return p;
    }));
  }

  const ERRORS = {
    microphone_denied: 'Your microphone is blocked. Allow it from the address bar, then tap again.',
    at_capacity: 'All lines are busy. Try again in a minute.',
    connect_failed: "Couldn't connect. Check your network and try again.",
    call_rejected: "The conversation couldn't start. Try again in a moment.",
    autoplay_blocked: 'Your browser blocked the audio. Tap the button again.',
  };

  btn.addEventListener('click', function () {
    if (call && (state === 'connecting' || state === 'ringing' || state === 'active')) { call.stop(); return; }
    showError('');
    if (typeof window.BolnaWebCall !== 'function') { showError('The voice guide is still loading. Try again in a second.'); return; }
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
    serverError = '';
    lines.replaceChildren();
    muteBtn.textContent = 'Mute';
    call = new window.BolnaWebCall({
      transcript: 'final',
      getSession: async function () {
        const r = await fetch('/api/talk-session', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: lang }),
        });
        const d = await r.json().catch(function () { return {}; });
        if (!r.ok) { serverError = d.error || ''; throw new Error(serverError || 'session failed'); }
        return d;
      },
    });
    call.on('state-change', render);
    call.on('volume-level', function (v) { ring.style.transform = 'scale(' + (1 + Math.min(1, v) * 0.45).toFixed(3) + ')'; });
    call.on('transcript', drawTranscript);
    call.on('error', function (e) {
      showError((e && e.code === 'mint_failed' && serverError) || ERRORS[e && e.code] || "Couldn't start the conversation. Try again shortly.");
    });
    call.on('call-end', function () {
      render('ended');
      $('tav-hint').textContent = quietReason === 'call-placed' ? 'Asha stepped away so you can take your phone call.'
        : quietReason === 'recording' ? 'Paused so you can listen to the recording.'
        : 'Want a real phone call? Use the demo form below.';
      quietReason = '';
    });
    render('connecting');
    call.start().catch(function () { if (state !== 'active') render('ended'); });
  });

  // A real phone call was placed (demo form / Call me) or a recording started: Asha hangs up so voices don't overlap.
  let quietReason = '';
  window.addEventListener('admivoice:quiet', function (e) {
    if (!call || !(state === 'connecting' || state === 'ringing' || state === 'active')) return;
    quietReason = (e.detail && e.detail.reason) || '';
    call.stop();
  });

  muteBtn.addEventListener('click', function () {
    if (!call || state !== 'active') return;
    const m = !call.isMuted();
    call.setMuted(m);
    muteBtn.textContent = m ? 'Unmute' : 'Mute';
  });
})();
