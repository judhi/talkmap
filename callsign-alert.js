/* callsign-alert.js — Drop-in Callsign Watchlist & Alert module for TalkMap v2 */
(function () {
  'use strict';

  const LS_KEY = 'talkmap_callsign_alert_v1';

  const VALID_MODES = [
    'off',
    'chime',
    'voice',
    'chime_voice',
    'voice_tg',
    'chime_voice_tg'
  ];

  const defaultCfg = {
    enabled: false,
    mode: 'chime_voice',
    watchlist: [] // [{ call: 'A65IV', enabled: true }, ...]
  };

  let cfg = loadCfg();
  let draftList = [];
  let activeAlerts = new Map(); // callsign -> { call, name, location, tg, ts }
  let audioCtx = null;

  function normalizeWatchlist(input) {
    const raw = Array.isArray(input) ? input : String(input || '').split(',');
    const out = [];
    const seen = new Set();
    raw.forEach(item => {
      let cs = '';
      let enabled = true;
      if (item && typeof item === 'object') {
        cs = String(item.call || '').trim().toUpperCase();
        enabled = item.enabled !== false;
      } else {
        cs = String(item || '').trim().toUpperCase();
      }
      if (cs && !seen.has(cs)) {
        seen.add(cs);
        out.push({ call: cs, enabled });
      }
    });
    return out;
  }

  function loadCfg() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            enabled: Boolean(parsed.enabled),
            mode: VALID_MODES.includes(parsed.mode) ? parsed.mode : 'chime_voice',
            watchlist: normalizeWatchlist(parsed.watchlist)
          };
        }
      }
    } catch {}
    return { ...defaultCfg, watchlist: [] };
  }

  function saveCfg() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(cfg));
    } catch {}
  }

  function unlockAudio() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch {}
  }

  function playChime() {
    try {
      unlockAudio();
      if (!audioCtx) return;
      const now = audioCtx.currentTime;
      const freqs = [880, 1174.66]; // A5 -> D6 clean two-tone alert
      freqs.forEach((f, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + idx * 0.14);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.28);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.30);
      });
    } catch {}
  }

  function speakAlert(call, tg, includeTg) {
    try {
      if (!('speechSynthesis' in window)) return;
      const spacedCall = String(call || '').toUpperCase().split('').join(' ');
      const text = includeTg && tg
        ? `${spacedCall} on T G ${String(tg)}`
        : spacedCall;
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 0.95;
      utter.pitch = 1.0;
      window.speechSynthesis.speak(utter);
    } catch {}
  }

  function triggerAlertAudio(call, tg, modeOverride) {
    const mode = modeOverride || cfg.mode;
    if (!modeOverride && !cfg.enabled) return;
    if (mode === 'off') return;

    const withChime = mode === 'chime' || mode === 'chime_voice' || mode === 'chime_voice_tg';
    const withVoice = mode === 'voice' || mode === 'chime_voice' || mode === 'voice_tg' || mode === 'chime_voice_tg';
    const includeTg = mode === 'voice_tg' || mode === 'chime_voice_tg';

    if (withChime) playChime();
    if (withVoice) {
      const delay = withChime ? 320 : 0;
      setTimeout(() => speakAlert(call, tg, includeTg), delay);
    }
  }

  function fmtUtcTime(ts) {
    return new Date(ts || Date.now()).toISOString().slice(11, 19);
  }

  function injectStyles() {
    if (document.getElementById('tm-alert-styles')) return;
    const style = document.createElement('style');
    style.id = 'tm-alert-styles';
    style.textContent = `
      .tm-alert-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(5, 9, 14, 0.55);
        display: none;
        align-items: center;
        justify-content: center;
        z-index: 2000;
        padding: 16px;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .tm-alert-backdrop.open { display: flex; }
      .tm-alert-modal {
        width: 100%;
        max-width: 520px;
        background: #111923;
        color: #e6edf3;
        border: 1px solid #243242;
        border-radius: 12px;
        overflow: hidden;
        font-size: 13px;
        box-shadow: 0 20px 48px rgba(0, 0, 0, 0.55);
      }
      .tm-alert-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        background: #0e1620;
        border-bottom: 1px solid #243242;
        font-weight: 700;
        font-size: 14px;
      }
      .tm-alert-body {
        padding: 14px 16px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        max-height: 68vh;
        overflow-y: auto;
      }
      .tm-alert-ftr {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        padding: 12px 16px;
        background: #0e1620;
        border-top: 1px solid #243242;
      }
      .tm-alert-label {
        color: #8b9bb0;
        display: block;
        margin-bottom: 6px;
        font-size: 12px;
        font-weight: 500;
      }
      .tm-alert-add-row {
        display: flex;
        gap: 8px;
        align-items: center;
      }
      .tm-alert-input, .tm-alert-select {
        width: 100%;
        background: #0d151e;
        color: #e6edf3;
        border: 1px solid #243242;
        border-radius: 7px;
        padding: 8px 10px;
        font-size: 13px;
        box-sizing: border-box;
        outline: none;
      }
      .tm-alert-input:focus, .tm-alert-select:focus {
        border-color: #10b981;
      }
      .tm-alert-input-cs {
        text-transform: uppercase;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }
      .tm-alert-badges {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        min-height: 44px;
        padding: 10px;
        background: #0d151e;
        border: 1px solid #1e2c3a;
        border-radius: 8px;
        align-items: center;
      }
      .tm-alert-badges-empty {
        color: #64748b;
        font-size: 12px;
      }
      .tm-alert-badge-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        user-select: none;
        transition: all 0.14s ease;
        border: 1px solid #10b981;
        background: rgba(16, 185, 129, 0.16);
        color: #ecfdf5;
        box-shadow: 0 0 8px rgba(16, 185, 129, 0.25);
      }
      .tm-alert-badge-chip:hover {
        filter: brightness(1.12);
      }
      .tm-alert-badge-chip.is-dim {
        border-color: #334155;
        background: rgba(30, 41, 59, 0.5);
        color: #94a3b8;
        opacity: 0.55;
        box-shadow: none;
      }
      .tm-alert-badge-chip.is-dim:hover {
        opacity: 0.85;
      }
      .tm-alert-badge-x {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 16px;
        height: 16px;
        border-radius: 999px;
        border: none;
        background: transparent;
        color: inherit;
        font-size: 13px;
        line-height: 1;
        padding: 0;
        cursor: pointer;
        opacity: 0.75;
      }
      .tm-alert-badge-x:hover {
        opacity: 1;
        background: rgba(255, 255, 255, 0.12);
      }
      .tm-alert-btn {
        background: #0d151e;
        color: #e6edf3;
        border: 1px solid #243242;
        border-radius: 6px;
        padding: 7px 12px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .tm-alert-btn:hover { border-color: #38bdf8; }
      .tm-alert-btn.green {
        background: #10b981;
        border-color: #10b981;
        color: #052e16;
        font-weight: 700;
      }
      .tm-alert-btn.green:hover { filter: brightness(1.08); }
      .tm-alert-btn.amber { background: #3b2a0d; border-color: #f59e0b; color: #fde68a; }
      .tm-alert-btn.red { background: #3f1515; border-color: #ef4444; color: #fecaca; }
      .tm-alert-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 9px 10px;
        background: #16202c;
        border: 1px solid #243242;
        border-left: 3px solid #f59e0b;
        border-radius: 6px;
        flex-wrap: wrap;
      }
      .tm-alert-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        flex: 1;
      }
      .tm-alert-call {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-weight: 700;
        font-size: 14px;
        color: #fde68a;
      }
      .tm-alert-meta {
        font-size: 12px;
        color: #8b9bb0;
      }
      .tm-alert-tg {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-weight: 700;
        color: #38bdf8;
        cursor: pointer;
        text-decoration: underline;
        background: transparent;
        border: none;
        padding: 0;
        font-size: 12px;
      }
      .tm-alert-actions {
        display: flex;
        gap: 6px;
        flex-shrink: 0;
      }
    `;
    document.head.appendChild(style);
  }

  let ui = null;
  let attachedStore = null;
  let attachedSvc = null;

  function getActiveStore() {
    return attachedStore || window.__tmStoreV2 || null;
  }

  function renderDraftBadges() {
    if (!ui || !ui.badgesWrap) return;
    if (!draftList.length) {
      ui.badgesWrap.innerHTML = `<span class="tm-alert-badges-empty">No callsigns added yet.</span>`;
      return;
    }
    ui.badgesWrap.innerHTML = draftList.map((item, idx) => `
      <span class="tm-alert-badge-chip${item.enabled ? '' : ' is-dim'}" data-idx="${idx}" title="Click to ${item.enabled ? 'mute' : 'enable'} alerts for ${item.call}">
        <span>${item.call}</span>
        <button type="button" class="tm-alert-badge-x" data-remove="${idx}" title="Remove ${item.call}" aria-label="Remove ${item.call}">×</button>
      </span>
    `).join('');
  }

  function addFromInput() {
    if (!ui || !ui.callIn) return;
    const raw = ui.callIn.value;
    const parts = String(raw || '').split(/[\s,;]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
    if (!parts.length) return;
    parts.forEach(cs => {
      const existing = draftList.find(item => item.call === cs);
      if (existing) {
        existing.enabled = true;
      } else {
        draftList.push({ call: cs, enabled: true });
      }
    });
    ui.callIn.value = '';
    renderDraftBadges();
    ui.callIn.focus();
  }

  function buildUI() {
    if (ui) return;
    injectStyles();

    const cfgBackdrop = document.createElement('div');
    cfgBackdrop.className = 'tm-alert-backdrop';
    cfgBackdrop.id = 'tmAlertCfgModal';
    cfgBackdrop.innerHTML = `
      <div class="tm-alert-modal" role="dialog" aria-modal="true" aria-label="Callsign Alert Watchlist">
        <div class="tm-alert-hdr">
          <span>Callsign Alert Watchlist</span>
          <button type="button" class="tm-alert-btn" id="tmAlertCfgClose" style="padding:4px 9px;">✕</button>
        </div>
        <div class="tm-alert-body">
          <div>
            <span class="tm-alert-label">Callsigns to watch</span>
            <div class="tm-alert-add-row">
              <input type="text" id="tmAlertCallInput" class="tm-alert-input tm-alert-input-cs" placeholder="Enter callsign (e.g. A65IV)" autocomplete="off" />
              <button type="button" class="tm-alert-btn green" id="tmAlertAddBtn">Add</button>
            </div>
          </div>
          <div class="tm-alert-badges" id="tmAlertBadges"></div>
          <div>
            <span class="tm-alert-label">Alert sound mode</span>
            <select id="tmAlertMode" class="tm-alert-select">
              <option value="off">Off (visual pop-up only)</option>
              <option value="chime">Chime</option>
              <option value="voice">Voice (callsign only)</option>
              <option value="chime_voice">Chime + Voice (callsign only)</option>
              <option value="voice_tg">Voice (callsign &amp; TG)</option>
              <option value="chime_voice_tg">Chime + Voice (callsign &amp; TG)</option>
            </select>
          </div>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:13px;">
            <input type="checkbox" id="tmAlertEnable" />
            <span>Enable Alert</span>
          </label>
          <div>
            <button type="button" class="tm-alert-btn" id="tmAlertTestBtn">Test Sound / Voice</button>
          </div>
        </div>
        <div class="tm-alert-ftr">
          <button type="button" class="tm-alert-btn" id="tmAlertCfgCancel">Cancel</button>
          <button type="button" class="tm-alert-btn green" id="tmAlertCfgSave">Save</button>
        </div>
      </div>
    `;
    document.body.appendChild(cfgBackdrop);

    const popBackdrop = document.createElement('div');
    popBackdrop.className = 'tm-alert-backdrop';
    popBackdrop.id = 'tmAlertPopModal';
    popBackdrop.innerHTML = `
      <div class="tm-alert-modal">
        <div class="tm-alert-hdr">
          <span>Watchlist Callsign Detected</span>
          <span style="font-size:11px;color:#8b9bb0;" id="tmAlertPopCount">0</span>
        </div>
        <div class="tm-alert-body" id="tmAlertPopList"></div>
      </div>
    `;
    document.body.appendChild(popBackdrop);

    ui = {
      cfgBackdrop,
      popBackdrop,
      popList: popBackdrop.querySelector('#tmAlertPopList'),
      popCount: popBackdrop.querySelector('#tmAlertPopCount'),
      callIn: cfgBackdrop.querySelector('#tmAlertCallInput'),
      addBtn: cfgBackdrop.querySelector('#tmAlertAddBtn'),
      badgesWrap: cfgBackdrop.querySelector('#tmAlertBadges'),
      modeSel: cfgBackdrop.querySelector('#tmAlertMode'),
      enableChk: cfgBackdrop.querySelector('#tmAlertEnable')
    };

    cfgBackdrop.querySelector('#tmAlertCfgClose').onclick = closeConfigModal;
    cfgBackdrop.querySelector('#tmAlertCfgCancel').onclick = closeConfigModal;
    cfgBackdrop.addEventListener('click', (e) => {
      if (e.target === cfgBackdrop) closeConfigModal();
    });

    ui.addBtn.onclick = addFromInput;
    ui.callIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        addFromInput();
      }
    });

    ui.badgesWrap.addEventListener('click', (e) => {
      const remBtn = e.target.closest('[data-remove]');
      if (remBtn) {
        e.stopPropagation();
        const idx = Number(remBtn.getAttribute('data-remove'));
        if (!Number.isNaN(idx)) {
          draftList.splice(idx, 1);
          renderDraftBadges();
        }
        return;
      }
      const chip = e.target.closest('[data-idx]');
      if (chip) {
        const idx = Number(chip.getAttribute('data-idx'));
        if (!Number.isNaN(idx) && draftList[idx]) {
          draftList[idx].enabled = !draftList[idx].enabled;
          renderDraftBadges();
        }
      }
    });

    cfgBackdrop.querySelector('#tmAlertTestBtn').onclick = () => {
      unlockAudio();
      triggerAlertAudio('A65IV', '91', ui.modeSel.value);
    };

    cfgBackdrop.querySelector('#tmAlertCfgSave').onclick = () => {
      unlockAudio();
      if (ui.callIn.value.trim()) addFromInput();
      cfg.watchlist = draftList.map(item => ({ call: item.call, enabled: Boolean(item.enabled) }));
      cfg.mode = ui.modeSel.value;
      cfg.enabled = ui.enableChk.checked;
      saveCfg();
      closeConfigModal();
    };

    ui.popList.addEventListener('click', (e) => {
      const tgBtn = e.target.closest('[data-switch-tg]');
      if (tgBtn) {
        const tg = tgBtn.getAttribute('data-switch-tg');
        const store = getActiveStore();
        if (store && typeof store.setPrimaryTg === 'function') {
          store.setPrimaryTg(tg);
        }
        return;
      }
      const dismissBtn = e.target.closest('[data-dismiss]');
      if (dismissBtn) {
        const dismissCall = dismissBtn.getAttribute('data-dismiss');
        const entry = cfg.watchlist.find(w => w.call === dismissCall);
        if (entry) entry.enabled = false;
        saveCfg();
        activeAlerts.delete(dismissCall);
        renderPop();
        return;
      }
      const snoozeBtn = e.target.closest('[data-snooze]');
      if (snoozeBtn) {
        const snoozeCall = snoozeBtn.getAttribute('data-snooze');
        activeAlerts.delete(snoozeCall);
        renderPop();
      }
    });
  }

  function openConfigModal() {
    if (!ui) buildUI();
    unlockAudio();
    draftList = cfg.watchlist.map(item => ({ call: item.call, enabled: Boolean(item.enabled) }));
    ui.callIn.value = '';
    renderDraftBadges();
    ui.modeSel.value = cfg.mode;
    ui.enableChk.checked = cfg.enabled;
    ui.cfgBackdrop.classList.add('open');
    setTimeout(() => ui.callIn && ui.callIn.focus(), 50);
  }

  function closeConfigModal() {
    if (ui) ui.cfgBackdrop.classList.remove('open');
  }

  function renderPop() {
    if (!ui || !ui.popBackdrop) return;
    const items = Array.from(activeAlerts.values());
    if (!items.length) {
      ui.popBackdrop.classList.remove('open');
      return;
    }
    ui.popCount.textContent = `${items.length} active`;
    ui.popList.innerHTML = items.map(item => `
      <div class="tm-alert-row">
        <div class="tm-alert-info">
          <div>
            <span class="tm-alert-call">${item.call}</span>
            ${item.name ? ` <span style="color:#e6edf3;">${item.name}</span>` : ''}
          </div>
          <div class="tm-alert-meta">
            ${item.location || 'Unknown location'} •
            <button type="button" class="tm-alert-tg" data-switch-tg="${item.tg}" title="Switch primary monitor to TG ${item.tg}">TG ${item.tg}</button> •
            ${fmtUtcTime(item.ts)} UTC
          </div>
        </div>
        <div class="tm-alert-actions">
          <button type="button" class="tm-alert-btn amber" data-snooze="${item.call}">SNOOZE</button>
          <button type="button" class="tm-alert-btn red" data-dismiss="${item.call}">DISMISS</button>
        </div>
      </div>
    `).join('');
    ui.popBackdrop.classList.add('open');
  }

  function handleTransmission({ call, name, location, tg, ts }) {
    if (!cfg.enabled) return;
    const cs = String(call || '').trim().toUpperCase();
    if (!cs) return;
    const watchItem = cfg.watchlist.find(w => w.call === cs);
    if (!watchItem || !watchItem.enabled) return;

    const alreadyOpen = activeAlerts.has(cs);
    const svc = attachedSvc || window.__tmServicesV2 || null;
    const geo = (!location && svc && svc.lookupGeo) ? svc.lookupGeo(cs) : null;
    const entry = {
      call: cs,
      name: name || (alreadyOpen ? activeAlerts.get(cs).name : ''),
      location: location || (geo ? geo.country : '') || (alreadyOpen ? activeAlerts.get(cs).location : ''),
      tg: String(tg || ''),
      ts: ts || Date.now()
    };
    activeAlerts.set(cs, entry);
    renderPop();

    if (!alreadyOpen) {
      triggerAlertAudio(cs, entry.tg);
    }

    if (svc && typeof svc.resolveCallsignGeo === 'function') {
      svc.resolveCallsignGeo(cs, (exact) => {
        if (exact && exact.city && activeAlerts.has(cs)) {
          activeAlerts.get(cs).location = exact.city;
          renderPop();
        }
      });
    }
  }

  function init({ store, svc }) {
    attachedStore = store || null;
    attachedSvc = svc || window.__tmServicesV2 || null;
    buildUI();
  }

  window.TalkMapAlert = {
    init,
    openConfig: openConfigModal,
    handleTransmission,
    getConfig: () => ({
      ...cfg,
      watchlist: cfg.watchlist.filter(w => w.enabled).map(w => w.call),
      allWatchlist: cfg.watchlist.map(w => ({ ...w }))
    })
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildUI);
  } else {
    buildUI();
  }
})();
