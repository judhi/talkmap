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
    watchlist: [] // ['A65IV', 'YD1BCL', ...]
  };

  let cfg = loadCfg();
  let activeAlerts = new Map(); // callsign -> { call, name, location, tg, ts }
  let audioCtx = null;

  function loadCfg() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            enabled: Boolean(parsed.enabled),
            mode: VALID_MODES.includes(parsed.mode) ? parsed.mode : 'chime_voice',
            watchlist: normalizeList(parsed.watchlist)
          };
        }
      }
    } catch {}
    return { ...defaultCfg };
  }

  function saveCfg() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(cfg));
    } catch {}
  }

  function normalizeList(input) {
    const arr = Array.isArray(input) ? input : String(input || '').split(',');
    const out = [];
    const seen = new Set();
    arr.forEach(item => {
      const cs = String(item || '').trim().toUpperCase();
      if (cs && !seen.has(cs)) {
        seen.add(cs);
        out.push(cs);
      }
    });
    return out;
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
      .tm-alert-fab {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 1900;
        background: #111923;
        color: #e6edf3;
        border: 1px solid #243242;
        border-radius: 6px;
        padding: 7px 12px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .tm-alert-fab.on {
        border-color: #10b981;
        color: #6ee7b7;
        background: #0f2f2b;
      }
      .tm-alert-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(5, 9, 14, 0.40);
        display: none;
        align-items: center;
        justify-content: center;
        z-index: 2000;
        padding: 16px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .tm-alert-backdrop.open { display: flex; }
      .tm-alert-modal {
        width: 100%;
        max-width: 560px;
        background: #111923;
        color: #e6edf3;
        border: 1px solid #243242;
        border-radius: 8px;
        overflow: hidden;
        font-size: 13px;
      }
      .tm-alert-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: #0e1620;
        border-bottom: 1px solid #243242;
        font-weight: 700;
      }
      .tm-alert-body {
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        max-height: 60vh;
        overflow-y: auto;
      }
      .tm-alert-ftr {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        padding: 10px 14px;
        background: #0e1620;
        border-top: 1px solid #243242;
      }
      .tm-alert-btn {
        background: #0d151e;
        color: #e6edf3;
        border: 1px solid #243242;
        border-radius: 5px;
        padding: 5px 10px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .tm-alert-btn:hover { border-color: #38bdf8; }
      .tm-alert-btn.green { background: #0f3d2e; border-color: #10b981; color: #a7f3d0; }
      .tm-alert-btn.amber { background: #3b2a0d; border-color: #f59e0b; color: #fde68a; }
      .tm-alert-btn.red { background: #3f1515; border-color: #ef4444; color: #fecaca; }
      .tm-alert-input, .tm-alert-select {
        width: 100%;
        background: #0d151e;
        color: #e6edf3;
        border: 1px solid #243242;
        border-radius: 5px;
        padding: 7px 10px;
        font-size: 13px;
        box-sizing: border-box;
      }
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

  let ui = {};
  let attachedStore = null;
  let attachedSvc = null;

  function getActiveStore() {
    return attachedStore || window.__tmStoreV2 || null;
  }

  function buildUI() {
    injectStyles();

    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'tm-alert-fab';
    fab.id = 'tmAlertFab';
    fab.title = 'Configure Callsign Watchlist & Alerts';
    fab.addEventListener('click', openConfigModal);
    document.body.appendChild(fab);

    const cfgBackdrop = document.createElement('div');
    cfgBackdrop.className = 'tm-alert-backdrop';
    cfgBackdrop.id = 'tmAlertCfgModal';
    cfgBackdrop.innerHTML = `
      <div class="tm-alert-modal">
        <div class="tm-alert-hdr">
          <span>Callsign Alert Watchlist</span>
          <button type="button" class="tm-alert-btn" id="tmAlertCfgClose">✕</button>
        </div>
        <div class="tm-alert-body">
          <label>
            <span style="color:#8b9bb0;display:block;margin-bottom:4px;">Callsigns to watch (comma-separated)</span>
            <textarea id="tmAlertWatchlist" class="tm-alert-input" rows="3" placeholder="A65IV, YD1BCL, 9M2P/P"></textarea>
          </label>
          <label>
            <span style="color:#8b9bb0;display:block;margin-bottom:4px;">Alert sound mode</span>
            <select id="tmAlertMode" class="tm-alert-select">
              <option value="off">Off (visual pop-up only)</option>
              <option value="chime">Chime</option>
              <option value="voice">Voice (callsign only)</option>
              <option value="chime_voice">Chime + Voice (callsign only)</option>
              <option value="voice_tg">Voice (callsign &amp; TG)</option>
              <option value="chime_voice_tg">Chime + Voice (callsign &amp; TG)</option>
            </select>
          </label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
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
      fab,
      cfgBackdrop,
      popBackdrop,
      popList: popBackdrop.querySelector('#tmAlertPopList'),
      popCount: popBackdrop.querySelector('#tmAlertPopCount'),
      watchIn: cfgBackdrop.querySelector('#tmAlertWatchlist'),
      modeSel: cfgBackdrop.querySelector('#tmAlertMode'),
      enableChk: cfgBackdrop.querySelector('#tmAlertEnable')
    };

    cfgBackdrop.querySelector('#tmAlertCfgClose').onclick = closeConfigModal;
    cfgBackdrop.querySelector('#tmAlertCfgCancel').onclick = closeConfigModal;
    cfgBackdrop.querySelector('#tmAlertTestBtn').onclick = () => {
      unlockAudio();
      triggerAlertAudio('A65IV', '91', ui.modeSel.value);
    };
    cfgBackdrop.querySelector('#tmAlertCfgSave').onclick = () => {
      unlockAudio();
      cfg.watchlist = normalizeList(ui.watchIn.value);
      cfg.mode = ui.modeSel.value;
      cfg.enabled = ui.enableChk.checked;
      saveCfg();
      syncFab();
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
        cfg.watchlist = cfg.watchlist.filter(c => c !== dismissCall);
        saveCfg();
        activeAlerts.delete(dismissCall);
        syncFab();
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

    syncFab();
  }

  function syncFab() {
    if (!ui.fab) return;
    const count = cfg.watchlist.length;
    ui.fab.textContent = cfg.enabled ? `🔔 Alerts ON (${count})` : `🔕 Alerts (${count})`;
    ui.fab.classList.toggle('on', cfg.enabled && count > 0);
  }

  function openConfigModal() {
    unlockAudio();
    ui.watchIn.value = cfg.watchlist.join(', ');
    ui.modeSel.value = cfg.mode;
    ui.enableChk.checked = cfg.enabled;
    ui.cfgBackdrop.classList.add('open');
  }

  function closeConfigModal() {
    ui.cfgBackdrop.classList.remove('open');
  }

  function renderPop() {
    if (!ui.popBackdrop) return;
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
    if (!cs || !cfg.watchlist.includes(cs)) return;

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
    if (!ui.fab) buildUI();
  }

  window.TalkMapAlert = {
    init,
    openConfig: openConfigModal,
    handleTransmission,
    getConfig: () => ({ ...cfg, watchlist: [...cfg.watchlist] })
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (!ui.fab) buildUI();
    });
  } else {
    buildUI();
  }
})();
