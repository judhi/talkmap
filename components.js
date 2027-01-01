/* ==========================================================================
   TalkMap Shared UI Components (v2 isolated namespace)
   ========================================================================== */

(function () {
  'use strict';

  function formatAgo(tsMs) {
    const s = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`;
  }

  function formatClock(d) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function formatLocalTime(tz) {
    const now = new Date();
    if (!tz) {
      return {
        time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
        date: now.toDateString()
      };
    }
    try {
      const time = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).format(now);
      const date = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        weekday: 'short',
        month: 'short',
        day: 'numeric'
      }).format(now);
      const rawOffset = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        timeZoneName: 'shortOffset'
      }).formatToParts(now).find(p => p.type === 'timeZoneName')?.value || '';
      const utcLabel = rawOffset.replace(/^GMT/, 'UTC');
      return { time, date: utcLabel ? `${date} • ${utcLabel}` : date };
    } catch {
      return {
        time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
        date: now.toDateString()
      };
    }
  }

  function formatBadgeLabel(ch, fallbackTg) {
    const tg = String((ch && ch.tg) || fallbackTg || '').trim();
    const raw = String((ch && ch.label) || '').trim();
    if (!tg) return 'TG —';
    if (!raw) return `TG${tg}`;
    if (new RegExp(`\\bTG\\s*${tg}\\b`, 'i').test(raw)) return raw;
    return `${raw} TG${tg}`;
  }

  function isNumericTg(tg) {
    return /^\d+$/.test(String(tg || '').trim());
  }

  function formatPrimaryPillLabel(tg) {
    const clean = String(tg || '').trim();
    if (!clean) return 'TG —';
    return isNumericTg(clean) ? `TG ${clean}` : clean;
  }

  function formatRowTgLabel(tg) {
    const clean = String(tg || '').trim();
    if (!clean) return '—';
    return isNumericTg(clean) ? `TG ${clean}` : clean;
  }

  function formatHeroTgLabel(s, tg) {
    const clean = String(tg || '').trim();
    if (!clean) return 'TG —';
    if (!isNumericTg(clean)) {
      const channels = (s && Array.isArray(s.channels)) ? s.channels : [];
      const match = channels.find(c => String(c.tg) === clean);
      return (match && match.label) ? String(match.label).trim() : clean;
    }
    const channels = (s && Array.isArray(s.channels)) ? s.channels : [];
    const dir = (s && Array.isArray(s.tgDirectory)) ? s.tgDirectory : [];
    const match =
      channels.find(c => String(c.tg) === clean) ||
      dir.find(c => String(c.tg) === clean);
    const label = match && match.label ? String(match.label).trim() : '';
    if (!label) return `TG ${clean}`;
    if (new RegExp(`\\b${clean}\\b`).test(label)) return label;
    return `${label} (${clean})`;
  }

  function qrzUrl(cs) {
    const clean = String(cs || '').trim().toUpperCase().split('/')[0];
    return `https://www.qrz.com/db/${encodeURIComponent(clean)}`;
  }

  function fallbackLatLonToMaidenhead(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
    const clampedLon = Math.max(-180, Math.min(179.999999, lon));
    const clampedLat = Math.max(-90, Math.min(89.999999, lat));
    const adjLon = clampedLon + 180;
    const adjLat = clampedLat + 90;
    const fLon = Math.min(17, Math.floor(adjLon / 20));
    const fLat = Math.min(17, Math.floor(adjLat / 10));
    const remLon = adjLon - fLon * 20;
    const remLat = adjLat - fLat * 10;
    const sLon = Math.min(9, Math.floor(remLon / 2));
    const sLat = Math.min(9, Math.floor(remLat / 1));
    const subLon = Math.min(23, Math.floor(((remLon - sLon * 2) / 2) * 24));
    const subLat = Math.min(23, Math.floor(((remLat - sLat * 1) / 1) * 24));
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    return (
      A.charAt(fLon) + A.charAt(fLat) +
      String(sLon) + String(sLat) +
      A.charAt(subLon) + A.charAt(subLat)
    );
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cleanMaster(val) {
    if (window.__tmServicesV2 && typeof window.__tmServicesV2.stripMasterPrefix === 'function') {
      return window.__tmServicesV2.stripMasterPrefix(val);
    }
    const s = String(val || '').trim().replace(/^M:\s*/i, '').trim();
    return (!s || s === '--' || s === '—') ? '' : s;
  }

  function openTalkerPopup(row, activeFallback, photoFrame) {
    if (!row) return;
    const isSameAsActive = activeFallback &&
      String(activeFallback.cs || '').toUpperCase() === String(row.call || '').toUpperCase();
    const src = isSameAsActive ? { ...activeFallback, ...row } : row;

    const call = String(src.call || src.cs || '').toUpperCase();
    const name = src.name || '—';
    const iso = src.iso || '';
    const flagUrl = iso ? `https://flagcdn.com/w160/${iso}.png` : '';
    const rawImg =
      (row.image ? String(row.image).trim() : '') ||
      (isSameAsActive && activeFallback.image ? String(activeFallback.image).trim() : '');
    const imgUrl = rawImg ? rawImg.replace(/^http:\/\//i, 'https://') : '';
    const isCircle = photoFrame === 'circle';
    const dmrId =
      (row.id && row.id !== '0' ? row.id : '') ||
      (row.dmrId && row.dmrId !== '0' ? row.dmrId : '') ||
      (isSameAsActive && activeFallback.id && activeFallback.id !== '0' ? activeFallback.id : '');
    const master = cleanMaster(
      (row.master && row.master !== '--' ? row.master : '') ||
      (isSameAsActive && (activeFallback.master || activeFallback.linkName)) ||
      ''
    );
    const tgNum = src.tgNum || '';
    const slot = src.slot ? ` • TS${src.slot}` : '';
    const location = src.location || src.address || '';
    const wx = src.weather || null;
    const lt = formatLocalTime(src.timezone);

    const w = 400;
    const h = 300;
    const left = Math.max(0, Math.round((screen.width - w) / 2));
    const top = Math.max(0, Math.round((screen.height - h) / 2));

    const win = window.open(
      '',
      `tm_card_${call || 'info'}`,
      `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=no`
    );
    if (!win) return;

    const metaParts = [
      dmrId ? `ID ${dmrId}` : '',
      master ? `${master}` : '',
      location ? location : ''
    ].filter(Boolean);
    const metaLine = metaParts.join(' • ') || '—';

    const wxHtml = wx
      ? `<div class="wx-row">
           <span class="wx-icon">${escHtml(wx.icon || '🌤️')}</span>
           <div class="wx-vals">
             <span class="wx-c">${escHtml(wx.tempC)}°C</span>
             <span class="wx-sub">${escHtml(Math.round((wx.tempC * 9) / 5 + 32))}°F${Number.isFinite(wx.windKmh) ? ` • ${escHtml(wx.windKmh)} km/h` : ''}</span>
           </div>
         </div>`
      : `<div class="wx-empty">Weather unavailable</div>`;

    const photoHtml = imgUrl
      ? `<img id="opPhoto" src="${escHtml(imgUrl)}" alt="${escHtml(call)} photo" referrerpolicy="no-referrer" />
         <div id="opFallback" class="photo-fallback" style="display:none" aria-hidden="true">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c0-3.2 3.1-5.5 7-5.5s7 2.3 7 5.5"/></svg>
         </div>`
      : `<div class="photo-fallback" aria-hidden="true">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c0-3.2 3.1-5.5 7-5.5s7 2.3 7 5.5"/></svg>
         </div>`;

    win.document.open();
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escHtml(call)} — TalkMap</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; width: 100%; overflow: hidden; }
    body {
      display: flex;
      align-items: stretch;
      justify-content: center;
      background: radial-gradient(circle at 50% 20%, #0d1d34, #060b16 80%);
      color: #f1f5f9;
      font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
      padding: clamp(8px, 3vw, 14px);
    }
    .card {
      width: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: clamp(8px, 2.8vh, 12px);
      background: rgba(15, 25, 44, 0.78);
      border: 1px solid rgba(148, 163, 184, 0.28);
      border-radius: 14px;
      padding: clamp(10px, 3.8vw, 16px);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
      min-height: 0;
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-width: 0;
    }
    .head-left {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .flag {
      width: 34px;
      height: 22px;
      object-fit: cover;
      border-radius: 3px;
      flex-shrink: 0;
      box-shadow: 0 2px 6px rgba(0,0,0,0.35);
    }
    .call {
      font-size: clamp(1.35rem, 6.2vw, 1.85rem);
      font-weight: 800;
      line-height: 1;
      letter-spacing: 0.01em;
      background: linear-gradient(90deg, #7dd3fc, #38bdf8, #34d399);
      -webkit-background-clip: text;
      background-clip: text;
      -webkit-text-fill-color: transparent;
      color: #38bdf8;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tg {
      flex-shrink: 0;
      background: rgba(56, 189, 248, 0.14);
      border: 1px solid rgba(56, 189, 248, 0.42);
      color: #7dd3fc;
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 600;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .body {
      display: flex;
      align-items: center;
      gap: clamp(12px, 3.8vw, 18px);
      flex: 1 1 auto;
      min-height: 0;
    }
    .photo-box {
      width: clamp(88px, 32vh, 114px);
      height: clamp(88px, 32vh, 114px);
      flex: 0 0 auto;
      overflow: hidden;
      border-radius: ${isCircle ? '50%' : '12px'};
      border: 1px solid rgba(148, 163, 184, 0.35);
      background: #0b1424;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .photo-box img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center;
    }
    .photo-fallback {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #64748b;
    }
    .photo-fallback svg {
      width: 48%;
      height: 48%;
    }
    .info {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 6px;
      min-width: 0;
      flex: 1;
    }
    .name {
      font-size: clamp(0.95rem, 4.2vw, 1.18rem);
      font-weight: 600;
      color: #f8fafc;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .time-block {
      display: flex;
      align-items: baseline;
      gap: 7px;
      flex-wrap: wrap;
    }
    .time {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: clamp(1.18rem, 5.2vw, 1.5rem);
      font-weight: 600;
      color: #f8fafc;
      font-variant-numeric: tabular-nums;
      line-height: 1.05;
    }
    .date {
      font-size: 0.72rem;
      color: #94a3b8;
      white-space: nowrap;
    }
    .wx-row {
      display: flex;
      align-items: center;
      gap: 7px;
      margin-top: 2px;
    }
    .wx-icon {
      font-size: 1.35rem;
      line-height: 1;
    }
    .wx-vals {
      display: flex;
      flex-direction: column;
      line-height: 1.15;
    }
    .wx-c {
      font-size: 0.96rem;
      font-weight: 600;
      color: #fbbf24;
      font-variant-numeric: tabular-nums;
    }
    .wx-sub {
      font-size: 0.7rem;
      color: #94a3b8;
      font-variant-numeric: tabular-nums;
    }
    .wx-empty {
      font-size: 0.76rem;
      color: #64748b;
    }
    .foot {
      border-top: 1px solid rgba(148, 163, 184, 0.2);
      padding-top: 7px;
      font-size: 0.74rem;
      color: #94a3b8;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-variant-numeric: tabular-nums;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="head">
      <div class="head-left">
        ${flagUrl ? `<img class="flag" src="${escHtml(flagUrl)}" alt="">` : ''}
        <div class="call">${escHtml(call)}</div>
      </div>
      ${tgNum ? `<div class="tg">${escHtml(formatRowTgLabel(tgNum))}${escHtml(slot)}</div>` : ''}
    </div>
    <div class="body">
      <div class="photo-box" id="opPhotoWrap">${photoHtml}</div>
      <div class="info">
        <div class="name" id="opName" title="${escHtml(name)}">${escHtml(name)}</div>
        <div class="time-block">
          <span class="time" id="opTime">${escHtml(lt.time)}</span>
          <span class="date" id="opDate">${escHtml(lt.date)}</span>
        </div>
        <div id="opWxWrap">${wxHtml}</div>
      </div>
    </div>
    <div class="foot" id="opFoot" title="${escHtml(metaLine)}">${escHtml(metaLine)}</div>
  </div>
  <script>
    (function () {
      var img = document.getElementById('opPhoto');
      var fb = document.getElementById('opFallback');
      if (img && fb) {
        img.addEventListener('error', function () {
          img.style.display = 'none';
          fb.style.display = 'flex';
        });
      }
    })();
  </script>
</body>
</html>`);
    win.document.close();
    win.focus();
    return win;
  }

  function patchTalkerPopup(win, patch) {
    if (!win || win.closed || !patch) return;
    const doc = win.document;
    if (!doc) return;
    if (patch.image) {
      const wrap = doc.getElementById('opPhotoWrap');
      if (wrap && !doc.getElementById('opPhoto')) {
        const cleanUrl = String(patch.image).trim().replace(/^http:\/\//i, 'https://');
        const img = doc.createElement('img');
        img.id = 'opPhoto';
        img.src = cleanUrl;
        img.alt = 'Operator photo';
        img.referrerPolicy = 'no-referrer';
        const fb = doc.createElement('div');
        fb.id = 'opFallback';
        fb.className = 'photo-fallback';
        fb.style.display = 'none';
        fb.setAttribute('aria-hidden', 'true');
        fb.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c0-3.2 3.1-5.5 7-5.5s7 2.3 7 5.5"/></svg>';
        img.addEventListener('error', () => {
          img.style.display = 'none';
          fb.style.display = 'flex';
        });
        wrap.innerHTML = '';
        wrap.appendChild(img);
        wrap.appendChild(fb);
      }
    }
    if (patch.timezone) {
      const lt = formatLocalTime(patch.timezone);
      const tEl = doc.getElementById('opTime');
      const dEl = doc.getElementById('opDate');
      if (tEl) tEl.textContent = lt.time;
      if (dEl) dEl.textContent = lt.date;
    }
    if (patch.weather) {
      const wx = patch.weather;
      const wxWrap = doc.getElementById('opWxWrap');
      if (wxWrap) {
        wxWrap.innerHTML = `<div class="wx-row">
          <span class="wx-icon">${escHtml(wx.icon || '🌤️')}</span>
          <div class="wx-vals">
            <span class="wx-c">${escHtml(wx.tempC)}°C</span>
            <span class="wx-sub">${escHtml(Math.round((wx.tempC * 9) / 5 + 32))}°F${Number.isFinite(wx.windKmh) ? ` • ${escHtml(wx.windKmh)} km/h` : ''}</span>
          </div>
        </div>`;
      }
    }
    if (patch.metaLine) {
      const fEl = doc.getElementById('opFoot');
      if (fEl) {
        fEl.textContent = patch.metaLine;
        fEl.title = patch.metaLine;
      }
    }
  }

  function mount(root, api) {
    const q = (slot) => root.querySelector(`[data-tm="${slot}"]`);
    const slotTopbar = q('topbar');
    const slotHero = q('hero');
    const slotPrimary = q('primary-panel');
    const slotSecondary = q('secondary-panel');

    let state = api.getState();
    let openPicker = null;
    let editingSlot = null;
    let clockIv = null;

    if (slotTopbar) {
      slotTopbar.innerHTML = `
        <style>
          .tm-topbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            border: none !important;
            box-shadow: none !important;
          }
          .tm-btn,
          .tm-select {
            border: none !important;
            outline: none !important;
            background: transparent !important;
            box-shadow: none !important;
          }
          .tm-select {
            background: var(--tm-accent-bg) !important;
            color: var(--tm-accent) !important;
          }
          .tm-btn:hover,
          .tm-select:hover {
            background: rgba(255, 255, 255, 0.08) !important;
          }
          .tm-brand {
            font-size: 0.84rem !important;
            align-items: baseline !important;
            gap: 4px !important;
          }
          .tm-brand-by {
            color: var(--tm-accent);
            font-size: 0.72em;
            font-weight: 500;
            opacity: 0.78;
            letter-spacing: 0.02em;
          }
          .tm-top-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
          .tm-top-center {
            display: inline-flex;
            align-items: center;
            font-family: var(--tm-mono);
            font-size: clamp(0.72rem, 1.8vw, 0.86rem);
            font-weight: 800;
            letter-spacing: 0.05em;
            color: #fbbf24;
            white-space: nowrap;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .tm-menu-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 30px;
            height: 30px;
            padding: 0 !important;
            border-radius: 7px;
            color: var(--tm-text);
            flex-shrink: 0;
            transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
          }
          .tm-menu-btn:hover {
            background: rgba(255, 255, 255, 0.09) !important;
            color: var(--tm-accent);
          }
          .tm-menu-btn.is-open {
            background: var(--tm-accent-bg) !important;
            color: var(--tm-accent) !important;
            box-shadow: inset 0 0 0 1px var(--tm-accent) !important;
          }
          .tm-menu-icon {
            width: 17px;
            height: 17px;
            display: block;
            transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
          }
          .tm-menu-btn.is-open .tm-menu-icon {
            transform: rotate(180deg);
          }
          .tm-menu-btn:focus-visible {
            outline: 2px solid var(--tm-accent);
            outline-offset: 2px;
          }

          .tm-qd-backdrop {
            display: none;
            position: fixed;
            top: var(--tm-qd-top, 56px);
            left: 0;
            right: 0;
            bottom: 0;
            z-index: 9990;
            padding: 10px 14px 16px;
            align-items: flex-start;
            justify-content: center;
            background: rgba(0, 0, 0, 0.14);
            opacity: 0;
            transition: opacity 0.18s ease;
          }
          .tm-qd-backdrop.open {
            display: flex;
          }
          .tm-qd-backdrop.is-visible {
            opacity: 1;
          }
          .tm-qd-panel {
            width: min(760px, 100%);
            max-height: calc(100dvh - var(--tm-qd-top, 56px) - 22px);
            overflow-y: auto;
            overscroll-behavior: contain;
            background: var(--tm-popover-bg, #1b1c1f);
            background: color-mix(in srgb, var(--tm-popover-bg, #1b1c1f) 76%, transparent);
            backdrop-filter: blur(18px) saturate(140%);
            -webkit-backdrop-filter: blur(18px) saturate(140%);
            border: 1px solid var(--tm-border);
            border-radius: 14px;
            padding: 18px 20px;
            box-shadow: 0 20px 52px rgba(0, 0, 0, 0.42);
            color: var(--tm-text);
            transform: translateY(-12px);
            opacity: 0;
            transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.18s ease;
          }
          .tm-qd-backdrop.is-visible .tm-qd-panel {
            transform: translateY(0);
            opacity: 1;
          }
          .tm-qd-view {
            display: flex;
            flex-direction: column;
            gap: 16px;
          }
          .tm-qd-view[hidden] {
            display: none !important;
          }
          .tm-qd-sec {
            display: flex;
            flex-direction: column;
            gap: 10px;
          }
          .tm-qd-sec-divider {
            height: 1px;
            background: var(--tm-border);
            opacity: 0.75;
          }
          .tm-qd-label {
            font-size: 0.76rem;
            font-weight: 700;
            letter-spacing: 0.06em;
            text-transform: uppercase;
            color: var(--tm-muted);
          }
          .tm-qd-theme-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(126px, 1fr));
            gap: 10px;
          }
          .tm-qd-theme-btn {
            display: inline-flex;
            align-items: center;
            gap: 10px;
            min-height: 44px;
            padding: 9px 14px;
            border-radius: 10px;
            border: 1px solid var(--sw-border, var(--tm-border));
            background: var(--sw-bg, var(--tm-surface));
            color: var(--sw-text, var(--tm-text));
            font-family: inherit;
            font-size: 0.88rem;
            font-weight: 600;
            line-height: 1.2;
            cursor: pointer;
            white-space: nowrap;
            transition: transform 0.14s ease, border-color 0.16s ease, box-shadow 0.16s ease;
          }
          .tm-qd-theme-btn:hover {
            transform: translateY(-1px);
            border-color: var(--sw-accent, var(--tm-accent));
          }
          .tm-qd-theme-btn.is-active {
            border-color: var(--sw-accent, var(--tm-accent));
            box-shadow: 0 0 0 2px var(--sw-accent, var(--tm-accent)), 0 6px 18px rgba(0, 0, 0, 0.25);
          }
          .tm-qd-theme-btn:focus-visible {
            outline: 2px solid var(--tm-accent);
            outline-offset: 2px;
          }
          .tm-qd-swatch-dot {
            width: 18px;
            height: 18px;
            border-radius: 999px;
            background: var(--sw-accent, #7dd3fc);
            box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.24);
            flex-shrink: 0;
          }
          .tm-qd-pages-grid {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 12px;
          }
          .tm-qd-page-btn {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            min-height: 60px;
            padding: 12px 16px;
            border-radius: 10px;
            border: 1px solid var(--tm-border);
            background: color-mix(in srgb, var(--tm-surface) 82%, transparent);
            color: var(--tm-text);
            font-family: inherit;
            text-align: left;
            text-decoration: none;
            cursor: pointer;
            transition: transform 0.14s ease, border-color 0.16s ease, background 0.16s ease;
          }
          .tm-qd-page-btn:hover {
            transform: translateY(-1px);
            border-color: var(--tm-accent);
            background: var(--tm-accent-bg);
          }
          .tm-qd-page-btn:focus-visible {
            outline: 2px solid var(--tm-accent);
            outline-offset: 2px;
          }
          .tm-qd-page-copy {
            display: flex;
            flex-direction: column;
            gap: 2px;
            min-width: 0;
          }
          .tm-qd-page-title {
            font-size: 0.94rem;
            font-weight: 700;
            color: var(--tm-text);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .tm-qd-page-sub {
            font-size: 0.76rem;
            color: var(--tm-muted);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .tm-qd-page-icon {
            width: 24px;
            height: 24px;
            color: var(--tm-accent);
            flex-shrink: 0;
          }
          .tm-qd-info-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
          }
          .tm-qd-back-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            min-height: 40px;
            padding: 8px 14px;
            border-radius: 9px;
            border: 1px solid var(--tm-border);
            background: color-mix(in srgb, var(--tm-surface) 80%, transparent);
            color: var(--tm-text);
            font-family: inherit;
            font-size: 0.86rem;
            font-weight: 600;
            cursor: pointer;
            transition: border-color 0.16s ease, background 0.16s ease;
          }
          .tm-qd-back-btn:hover {
            border-color: var(--tm-accent);
            background: var(--tm-accent-bg);
          }
          .tm-qd-back-btn:focus-visible {
            outline: 2px solid var(--tm-accent);
            outline-offset: 2px;
          }
          .tm-qd-info-meta {
            font-size: 0.78rem;
            color: var(--tm-muted);
            white-space: nowrap;
          }
          .tm-qd-info-head {
            display: flex;
            flex-direction: column;
            gap: 6px;
          }
          .tm-qd-info-title {
            margin: 0;
            font-size: clamp(1.2rem, 2.2vw, 1.55rem);
            font-weight: 700;
            letter-spacing: -0.015em;
            color: var(--tm-text);
            text-wrap: balance;
          }
          .tm-qd-info-desc {
            margin: 0;
            font-size: 0.92rem;
            line-height: 1.5;
            color: var(--tm-muted);
            max-width: 62ch;
          }
          .tm-qd-info-grid {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 12px;
          }
          .tm-qd-info-card {
            display: flex;
            flex-direction: column;
            gap: 6px;
            padding: 14px;
            border-radius: 10px;
            border: 1px solid var(--tm-border);
            background: color-mix(in srgb, var(--tm-surface) 74%, transparent);
          }
          .tm-qd-info-card-icon {
            width: 20px;
            height: 20px;
            color: var(--tm-accent);
          }
          .tm-qd-info-card-title {
            font-size: 0.9rem;
            font-weight: 700;
            color: var(--tm-text);
          }
          .tm-qd-info-card-body {
            font-size: 0.8rem;
            line-height: 1.45;
            color: var(--tm-muted);
          }
          .tm-qd-info-foot {
            padding-top: 10px;
            border-top: 1px solid var(--tm-border);
            font-size: 0.78rem;
            color: var(--tm-muted);
            text-align: center;
          }
          .tm-top-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
          @media (max-width: 720px), (orientation: portrait) {
            .tm-menu-btn {
              width: 28px;
              height: 28px;
            }
            .tm-qd-backdrop {
              padding: 8px 10px 12px;
            }
            .tm-qd-panel {
              padding: 14px 14px;
            }
            .tm-qd-theme-grid {
              grid-template-columns: repeat(3, minmax(0, 1fr));
              gap: 8px;
            }
            .tm-qd-theme-btn {
              min-height: 44px;
              padding: 8px 10px;
              font-size: 0.82rem;
              gap: 7px;
              justify-content: flex-start;
            }
            .tm-qd-swatch-dot {
              width: 15px;
              height: 15px;
            }
            .tm-brand {
              font-size: 0.74rem !important;
              gap: 3px !important;
            }
            .tm-top-center {
              font-size: 0.72rem;
              letter-spacing: 0.04em;
            }
          }
          @media (max-width: 560px) {
            .tm-qd-pages-grid,
            .tm-qd-info-grid {
              grid-template-columns: 1fr;
            }
            .tm-qd-theme-grid {
              grid-template-columns: repeat(2, minmax(0, 1fr));
            }
          }
          @media (max-height: 500px) and (orientation: landscape) {
            .tm-qd-panel {
              padding: 12px 16px;
            }
            .tm-qd-view {
              gap: 11px;
            }
            .tm-qd-theme-grid {
              grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
              gap: 8px;
            }
            .tm-qd-theme-btn {
              min-height: 40px;
              padding: 7px 11px;
              font-size: 0.82rem;
            }
            .tm-qd-page-btn {
              min-height: 50px;
              padding: 9px 12px;
            }
          }

          .tm-alert-btn-top {
            position: relative;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            padding: 5px 8px;
          }
          .tm-alert-badge {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-width: 16px;
            height: 16px;
            padding: 0 4px;
            border-radius: 999px;
            font-size: 0.65rem;
            font-weight: 700;
            background: rgba(148, 163, 184, 0.28);
            color: var(--tm-text);
          }
          .tm-alert-badge.is-on {
            background: #ef4444;
            color: #fff;
          }

          .tm-cfg-backdrop {
            display: none; position: fixed; inset: 0; background: rgba(0, 0, 0, 0.6);
            z-index: 9998; align-items: center; justify-content: center; padding: 16px;
          }
          .tm-cfg-backdrop.open { display: flex; }
          .tm-cfg-modal {
            width: min(400px, 100%); max-height: 88dvh; overflow-y: auto;
            background: var(--tm-popover-bg, #0f172a);
            border: 1px solid var(--tm-border); border-radius: 14px; padding: 18px 20px;
            box-shadow: 0 20px 48px rgba(0, 0, 0, 0.55); color: var(--tm-text);
          }
          .tm-cfg-head {
            display: flex; align-items: center; justify-content: space-between;
            margin-bottom: 14px; padding-bottom: 8px; border-bottom: 1px solid var(--tm-border);
            font-weight: 600; font-size: 0.95rem;
          }
          .tm-cfg-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
          .tm-cfg-field-row {
            display: flex; align-items: center; justify-content: flex-start; gap: 8px;
          }
          .tm-cfg-field label {
            font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--tm-muted);
          }
          .tm-cfg-detect { padding: 2px 8px; font-size: 0.7rem; line-height: 1.3; }
          .tm-cfg-geo-status { font-size: 0.72rem; color: var(--tm-muted); min-height: 1em; }
          .tm-cfg-geo-status.is-error { color: var(--tm-live, #ef4444); }
          .tm-cfg-input,
          .tm-cfg-select {
            background: var(--tm-surface); color: var(--tm-text); border: 1px solid var(--tm-border);
            border-radius: 8px; padding: 8px 10px; font-size: 0.88rem; outline: none;
          }
          .tm-cfg-input {
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            text-transform: uppercase;
          }
          .tm-cfg-input:focus,
          .tm-cfg-select:focus { border-color: var(--tm-accent); }
          .tm-cfg-seg {
            display: grid; grid-template-columns: 1fr 1fr; gap: 6px;
          }
          .tm-cfg-seg-btn {
            display: inline-flex; align-items: center; justify-content: center; gap: 6px;
            padding: 8px 10px; border-radius: 8px;
            border: 1px solid var(--tm-border); background: var(--tm-surface);
            color: var(--tm-muted); font-size: 0.8rem; font-weight: 600;
            cursor: pointer; transition: 0.14s ease;
          }
          .tm-cfg-seg-btn:hover { color: var(--tm-text); border-color: var(--tm-accent); }
          .tm-cfg-seg-btn.active {
            border-color: var(--tm-accent); background: var(--tm-accent-bg); color: var(--tm-accent);
          }
          .tm-cfg-seg-icon {
            width: 12px; height: 12px; border: 1.5px solid currentColor; display: inline-block; flex-shrink: 0;
          }
          .tm-cfg-seg-icon.rounded { border-radius: 3px; }
          .tm-cfg-seg-icon.circle { border-radius: 50%; }
          .tm-cfg-input-secret { text-transform: none; }
          .tm-cfg-divider {
            height: 1px; background: var(--tm-border); margin: 14px 0 12px; opacity: 0.7;
          }
          .tm-cfg-section-title {
            display: flex; align-items: center; justify-content: space-between; gap: 8px;
            font-size: 0.76rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
            color: var(--tm-text); margin-bottom: 8px;
          }
          .tm-cfg-lb-badge {
            font-size: 0.66rem; font-weight: 700; letter-spacing: 0.04em;
            color: #34d399; border: 1px solid rgba(52,211,153,0.45);
            background: rgba(52,211,153,0.12); padding: 2px 7px; border-radius: 999px;
          }
          .tm-cfg-key-row {
            display: flex; gap: 6px; align-items: stretch;
          }
          .tm-cfg-key-row .tm-cfg-input { flex: 1 1 auto; min-width: 0; }
          .tm-cfg-eye-btn { padding: 0 9px; font-size: 0.72rem; flex: 0 0 auto; }
          .tm-cfg-check-row {
            display: flex; align-items: center; gap: 7px; font-size: 0.74rem; color: var(--tm-muted);
            cursor: pointer; user-select: none; margin-top: 2px;
          }
          .tm-cfg-check-row input { margin: 0; accent-color: var(--tm-accent); }
          .tm-cfg-hint { font-size: 0.68rem; color: var(--tm-muted); opacity: 0.85; line-height: 1.3; }
          .tm-cfg-lb-status { font-size: 0.72rem; color: var(--tm-muted); min-height: 1em; margin-top: 2px; }
          .tm-cfg-lb-status.is-ok { color: #34d399; }
          .tm-cfg-lb-status.is-error { color: var(--tm-live, #ef4444); }
          .tm-cfg-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
          .tm-cfg-lb-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
          .tm-cfg-sync-row {
            display: flex; align-items: center; justify-content: space-between; gap: 8px;
            padding: 7px 9px; border-radius: 8px; margin-bottom: 8px;
            border: 1px solid var(--tm-border); background: rgba(255, 255, 255, 0.03);
            font-size: 0.72rem; color: var(--tm-muted);
          }
          .tm-cfg-sync-info { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .tm-cfg-sync-info.is-err { color: var(--tm-live, #ef4444); }
          .tm-cfg-sync-btns { display: inline-flex; gap: 4px; flex-shrink: 0; }
          .tm-cfg-sync-btns .tm-btn { padding: 3px 7px; font-size: 0.68rem; }
          .tm-root[data-logbook="0"] .tm-wb-badge,
          .tm-root[data-logbook="0"] .tm-work-log-btn,
          .tm-root[data-logbook="0"] .tm-log-backdrop,
          .tm-root[data-logbook="0"] .tm-exp-backdrop { display: none !important; }
          .tm-cfg-pend-tag { color: #fbbf24; font-weight: 600; }
          .tm-work-log-btn {
            position: absolute;
            bottom: -12px;
            left: 50%;
            transform: translateX(-50%);
            z-index: 6;
            display: inline-flex; align-items: center; justify-content: center; gap: 4px;
            height: 24px;
            padding: 0 12px;
            border-radius: 999px;
            border: 1.5px solid #34d399;
            background: var(--tm-popover-bg, #0f172a);
            color: #34d399;
            font-family: var(--tm-mono); font-size: 0.72rem; font-weight: 700;
            line-height: 1; letter-spacing: 0.03em;
            cursor: pointer; white-space: nowrap; flex: 0 0 auto;
            box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45), 0 0 10px rgba(52, 211, 153, 0.35);
            transition: transform 0.15s ease, background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
          }
          .tm-work-log-btn:hover {
            background: #34d399;
            border-color: #34d399;
            color: #0b0e14;
            transform: translateX(-50%) scale(1.06);
          }
          .tm-work-log-btn:focus-visible {
            outline: 2px solid #34d399; outline-offset: 2px;
          }
          .tm-log-backdrop,
          .tm-exp-backdrop {
            display: none; position: fixed; inset: 0; background: rgba(0, 0, 0, 0.48);
            z-index: 9999; align-items: center; justify-content: center; padding: 14px;
          }
          .tm-log-backdrop.open,
          .tm-exp-backdrop.open { display: flex; }
          .tm-log-modal {
            width: min(440px, 100%); max-height: 90dvh; overflow-y: auto;
            background: var(--tm-popover-bg, #0f172a);
            border: 1px solid var(--tm-border); border-radius: 14px;
            box-shadow: 0 22px 54px rgba(0, 0, 0, 0.6); color: var(--tm-text);
            display: flex; flex-direction: column;
          }
          .tm-log-hdr {
            display: flex; align-items: center; justify-content: space-between; gap: 8px;
            padding: 13px 16px; border-bottom: 1px solid var(--tm-border);
            font-size: 0.92rem; font-weight: 700;
          }
          .tm-log-hdr-left { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
          .tm-log-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 11px; }
          .tm-log-kv {
            display: grid; grid-template-columns: 92px minmax(0, 1fr);
            gap: 7px 10px; align-items: center; font-size: 0.8rem;
          }
          .tm-log-kv-lbl {
            color: var(--tm-muted); font-size: 0.7rem;
            text-transform: uppercase; letter-spacing: 0.05em;
          }
          .tm-log-call-val {
            display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap;
          }
          .tm-log-flag {
            width: 20px; height: 14px; object-fit: cover; border-radius: 2px;
            border: 1px solid rgba(255, 255, 255, 0.16); flex-shrink: 0;
          }
          .tm-log-call {
            font-family: var(--tm-mono); font-size: 0.98rem; font-weight: 800; color: var(--tm-accent);
          }
          .tm-log-txt {
            min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
            color: var(--tm-text);
          }
          .tm-log-inline-2 {
            display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 6px;
          }
          .tm-log-time-row {
            display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.9fr) auto; gap: 6px;
          }
          .tm-log-input,
          .tm-log-select,
          .tm-log-textarea {
            background: var(--tm-surface); color: var(--tm-text);
            border: 1px solid var(--tm-border); border-radius: 7px;
            padding: 6px 8px; font-size: 0.8rem; outline: none;
            width: 100%; box-sizing: border-box; font-family: inherit;
          }
          .tm-log-input.mono {
            font-family: var(--tm-mono);
          }
          .tm-log-input:focus,
          .tm-log-select:focus,
          .tm-log-textarea:focus { border-color: var(--tm-accent); }
          .tm-log-textarea {
            resize: vertical; min-height: 54px; line-height: 1.35;
          }
          .tm-rst-wrap {
            display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap;
          }
          .tm-vu-meter {
            display: inline-flex; align-items: center; gap: 4px;
            padding: 4px 6px; background: rgba(0, 0, 0, 0.28);
            border: 1px solid var(--tm-border); border-radius: 6px;
          }
          .tm-vu-bar {
            width: 20px; height: 10px; border-radius: 2px;
            border: 1px solid rgba(148, 163, 184, 0.24);
            background: rgba(148, 163, 184, 0.14);
            padding: 0; cursor: pointer;
            transition: background 0.1s ease, box-shadow 0.1s ease, border-color 0.1s ease;
          }
          .tm-vu-bar:focus-visible { outline: 2px solid var(--tm-accent); outline-offset: 1px; }
          .tm-vu-bar.lit.green {
            background: #10b981; border-color: #6ee7b7;
            box-shadow: 0 0 6px rgba(16, 185, 129, 0.55);
          }
          .tm-vu-bar.lit.red {
            background: #ef4444; border-color: #fca5a5;
            box-shadow: 0 0 6px rgba(239, 68, 68, 0.55);
          }
          .tm-rst-val {
            font-family: var(--tm-mono); font-size: 0.78rem; font-weight: 700;
            color: var(--tm-text); min-width: 2ch;
          }
          .tm-log-banner {
            padding: 7px 10px; border-radius: 8px; font-size: 0.74rem; line-height: 1.3;
            border: 1px solid var(--tm-border); background: rgba(255, 255, 255, 0.04);
            color: var(--tm-muted);
          }
          .tm-log-banner.is-warn {
            color: #fbbf24; border-color: rgba(251, 191, 36, 0.42);
            background: rgba(251, 191, 36, 0.1);
          }
          .tm-log-banner.is-info {
            color: #34d399; border-color: rgba(52, 211, 153, 0.35);
            background: rgba(52, 211, 153, 0.08);
          }
          .tm-log-status {
            font-size: 0.75rem; min-height: 1.1em; color: var(--tm-muted);
          }
          .tm-log-status.is-ok { color: #34d399; font-weight: 600; }
          .tm-log-status.is-warn { color: #fbbf24; font-weight: 600; }
          .tm-log-status.is-err { color: #f87171; font-weight: 600; }
          .tm-log-ftr {
            display: flex; align-items: center; justify-content: space-between; gap: 8px;
            padding: 11px 16px; border-top: 1px solid var(--tm-border);
          }
          .tm-log-ftr-right { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; }
          .tm-btn-green {
            padding: 7px 14px; border-radius: 8px;
            border: 1px solid #10b981; background: #10b981;
            color: #052e16; font-size: 0.8rem; font-weight: 700;
            cursor: pointer; transition: filter 0.14s ease, opacity 0.14s ease;
          }
          .tm-btn-green:hover:not(:disabled) { filter: brightness(1.08); }
          .tm-btn-green:disabled { opacity: 0.45; cursor: not-allowed; }
          .tm-btn-danger-ghost {
            padding: 5px 10px; border-radius: 7px;
            border: 1px solid rgba(248, 113, 113, 0.45);
            background: rgba(248, 113, 113, 0.1);
            color: #fca5a5; font-size: 0.74rem; font-weight: 600; cursor: pointer;
          }
          .tm-btn-danger-ghost:disabled { opacity: 0.4; cursor: not-allowed; }
          .tm-exp-radio-group { display: flex; flex-direction: column; gap: 7px; }
          .tm-exp-radio-lbl {
            display: flex; align-items: center; gap: 8px;
            font-size: 0.8rem; color: var(--tm-text); cursor: pointer;
            padding: 6px 8px; border-radius: 7px;
            border: 1px solid var(--tm-border); background: rgba(255, 255, 255, 0.02);
          }
          .tm-exp-radio-lbl input { margin: 0; accent-color: var(--tm-accent); }
          .tm-exp-clear-box {
            border-top: 1px solid var(--tm-border); padding-top: 10px; margin-top: 2px;
            display: flex; flex-direction: column; gap: 7px;
          }
          .tm-toast {
            position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%) translateY(16px);
            z-index: 10010; pointer-events: none; opacity: 0;
            padding: 8px 14px; border-radius: 999px;
            background: var(--tm-popover-bg, #0f172a);
            border: 1px solid var(--tm-border); color: var(--tm-text);
            box-shadow: 0 12px 30px rgba(0, 0, 0, 0.5);
            font-size: 0.78rem; font-weight: 600; white-space: nowrap;
            transition: opacity 0.2s ease, transform 0.2s ease;
          }
          .tm-toast.open { opacity: 1; transform: translateX(-50%) translateY(0); }
          .tm-toast.is-ok { border-color: rgba(52, 211, 153, 0.55); color: #34d399; }
          .tm-toast.is-warn { border-color: rgba(251, 191, 36, 0.55); color: #fbbf24; }
          .tm-toast.is-err { border-color: rgba(248, 113, 113, 0.55); color: #f87171; }
          .tm-call-row {
            display: flex; align-items: center; gap: 8px; min-width: 0; max-width: 100%;
          }
          .tm-call-row .tm-callsign {
            min-width: 0; flex: 0 1 auto;
          }
          .tm-wb-badge {
            display: inline-flex; align-items: center; justify-content: center;
            flex: 0 0 auto; font-family: var(--tm-mono); font-weight: 700;
            line-height: 1; letter-spacing: 0.03em; white-space: nowrap;
            border-radius: 4px; padding: 2px 6px; font-size: 0.64rem;
            border: 1px solid transparent; vertical-align: middle;
          }
          .tm-wb-badge.is-worked {
            color: #34d399;
            background: rgba(52, 211, 153, 0.14);
            border-color: rgba(52, 211, 153, 0.42);
          }
          .tm-wb-badge.is-new {
            color: #fbbf24;
            background: rgba(251, 191, 36, 0.12);
            border-color: rgba(251, 191, 36, 0.35);
          }
          .tm-wb-badge.is-row {
            font-size: 0.58rem; padding: 1px 4px; margin-left: 2px;
          }
          .tm-copy-dmr {
            cursor: pointer; user-select: none;
            transition: border-color 0.14s ease, color 0.14s ease, background 0.14s ease;
          }
          .tm-copy-dmr:hover {
            border-color: var(--tm-accent); color: var(--tm-text);
          }
          .tm-copy-dmr:focus-visible {
            outline: 2px solid var(--tm-accent); outline-offset: 2px; border-radius: 5px;
          }
          .tm-copy-dmr.is-copied {
            color: #34d399 !important; border-color: rgba(52, 211, 153, 0.6) !important;
          }
          .tm-cfg-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
          .tm-ui-icon {
            width: 16px; height: 16px; display: block; flex-shrink: 0;
          }
          .tm-ui-icon-sm {
            width: 14px; height: 14px; display: block; flex-shrink: 0;
          }
          .tm-icon-btn {
            display: inline-flex; align-items: center; justify-content: center;
            color: var(--tm-text);
          }

          .tm-head-left { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
          .tm-head-sep { color: var(--tm-muted); opacity: 0.6; }
          .tm-tg-badge {
            display: inline-flex; align-items: center; gap: 4px;
            padding: 2px 8px; border-radius: 999px; font-size: 0.68rem; font-weight: 600;
            border: 1px solid var(--tm-accent); background: var(--tm-accent-bg); color: var(--tm-accent);
            cursor: pointer; white-space: nowrap; transition: 0.15s ease;
          }
          .tm-tg-badge:hover { filter: brightness(1.12); }
          .tm-tg-badge.secondary {
            border-color: var(--tm-border); background: var(--tm-pill-bg); color: var(--tm-muted);
          }
          .tm-tg-badge.secondary.has-active {
            border-color: var(--tm-live); background: var(--tm-live-bg); color: var(--tm-live);
          }
          .tm-tg-badge.tm-sec-add-btn {
            display: none;
          }
          .tm-bottom.no-secondary .tm-tg-badge.tm-sec-add-btn {
            display: inline-flex;
          }
          @media (orientation: portrait) {
            .tm-tg-badge.tm-sec-add-btn,
            .tm-bottom.no-secondary .tm-tg-badge.tm-sec-add-btn {
              display: none;
            }
          }
          .tm-panel-tabs {
            display: none;
            align-items: stretch;
            gap: 0;
            flex: 0 0 auto;
            border: 1px solid var(--tm-border);
            border-bottom: none;
            border-radius: 14px 14px 0 0;
            overflow: hidden;
            background: transparent;
          }
          @media (orientation: portrait) {
            .tm-bottom {
              gap: 0;
            }
            .tm-bottom > .tm-panel {
              border-top: none;
              border-radius: 0 0 14px 14px;
            }
            .tm-bottom > .tm-panel > .tm-panel-head {
              display: none;
            }
            .tm-panel-tabs {
              display: flex;
            }
          }
          .tm-panel-tab {
            position: relative;
            flex: 1 1 0;
            min-width: 0;
            min-height: 50px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 5px;
            padding: 10px 8px;
            margin: 0;
            border: none;
            border-bottom: 1px solid var(--tm-border);
            border-radius: 0;
            background: rgba(0, 0, 0, 0.22);
            background: color-mix(in srgb, var(--tm-pill-bg) 72%, transparent);
            color: var(--tm-muted);
            font-size: 0.68rem;
            font-weight: 700;
            letter-spacing: 0.03em;
            text-align: center;
            cursor: pointer;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            transition: background 0.15s ease, color 0.15s ease;
          }
          .tm-panel-tab:focus-visible {
            outline: 2px solid var(--tm-accent);
            outline-offset: -2px;
          }
          .tm-tab-title {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          .tm-tg-badge.tm-tab-pill {
            flex: 0 0 auto;
            min-height: 28px;
            padding: 4px 9px;
            font-size: 0.7rem;
            line-height: 1;
            margin-left: 2px;
          }
          .tm-panel-tab:hover:not(.active) {
            color: var(--tm-text);
            background: color-mix(in srgb, var(--tm-surface) 60%, var(--tm-pill-bg));
          }
          .tm-panel-tab.active {
            background: var(--tm-surface);
            border-bottom-color: transparent;
            color: var(--tm-text);
          }
          .tm-panel-tab.active[data-tab="primary"] {
            color: var(--tm-accent);
          }
          .tm-panel-tab.active[data-tab="secondary"] {
            color: var(--tm-live);
          }
          .tm-panel-tab.has-live:not(.active) {
            color: var(--tm-live);
          }
          .tm-tab-dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            flex: 0 0 auto;
            background: currentColor;
            opacity: 0.45;
          }
          .tm-panel-tab.active .tm-tab-dot,
          .tm-panel-tab.has-live .tm-tab-dot {
            opacity: 1;
            box-shadow: 0 0 8px currentColor;
          }

          .tm-tg-popover {
            display: none; position: fixed; z-index: 9995;
            width: min(440px, calc(100vw - 24px));
            background: var(--tm-popover-bg, #0f172a); border: 1px solid var(--tm-border);
            border-radius: 12px; padding: 12px; box-shadow: 0 16px 38px rgba(0, 0, 0, 0.55);
          }
          .tm-tg-popover.open { display: block; }
          .tm-tg-pop-meta {
            display: flex; justify-content: space-between; align-items: center;
            font-size: 0.72rem; font-weight: 700; color: var(--tm-text);
            margin-bottom: 10px; padding: 0 2px;
          }
          .tm-tg-pop-close {
            background: transparent; border: 1px solid var(--tm-border);
            color: var(--tm-muted); border-radius: 6px; padding: 2px 7px;
            font-size: 0.72rem; cursor: pointer; line-height: 1.2;
          }
          .tm-tg-pop-close:hover { color: var(--tm-text); border-color: var(--tm-accent); }
          .tm-tg-add-row {
            display: flex; gap: 6px; align-items: center; margin-bottom: 10px;
          }
          .tm-tg-input {
            background: var(--tm-surface); color: var(--tm-text);
            border: 1px solid var(--tm-border); border-radius: 7px;
            padding: 7px 9px; font-size: 0.76rem; outline: none; min-width: 0;
            box-sizing: border-box;
          }
          .tm-tg-input:focus { border-color: var(--tm-accent); }
          .tm-tg-input-num {
            width: 82px; flex: 0 0 82px;
            font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          }
          .tm-tg-input-label { flex: 1 1 auto; }
          .tm-tg-add-btn {
            flex: 0 0 auto; padding: 7px 12px; border-radius: 7px;
            border: 1px solid var(--tm-live); background: var(--tm-live);
            color: #052e16; font-size: 0.74rem; font-weight: 700;
            cursor: pointer; white-space: nowrap;
          }
          .tm-tg-add-btn:hover { filter: brightness(1.08); }
          .tm-tg-chips {
            display: flex; flex-wrap: wrap; gap: 7px;
            min-height: 44px; max-height: 220px; overflow-y: auto;
            padding: 9px; border-radius: 8px;
            border: 1px solid var(--tm-border);
            background: rgba(0, 0, 0, 0.18);
            background: color-mix(in srgb, var(--tm-bg) 55%, transparent);
            align-items: flex-start; align-content: flex-start;
          }
          .tm-tg-chips-empty {
            color: var(--tm-muted); font-size: 0.74rem; padding: 4px 2px;
          }
          .tm-tg-chip {
            display: inline-flex; align-items: center; gap: 5px;
            padding: 5px 7px 5px 11px; border-radius: 999px;
            font-size: 0.74rem; font-weight: 600;
            cursor: pointer; user-select: none; white-space: nowrap;
            border: 1px solid var(--tm-border); background: var(--tm-surface);
            color: var(--tm-text); transition: all 0.14s ease;
          }
          .tm-tg-chip:hover { border-color: var(--tm-accent); }
          .tm-tg-chip.is-primary {
            border-color: var(--tm-accent); background: var(--tm-accent-bg);
            color: var(--tm-accent); box-shadow: 0 0 8px rgba(56, 189, 248, 0.25);
          }
          .tm-tg-chip.is-secondary {
            border-color: var(--tm-live); background: var(--tm-live-bg);
            color: var(--tm-live); box-shadow: 0 0 8px rgba(16, 185, 129, 0.25);
          }
          .tm-tg-chip.is-dim {
            opacity: 0.72;
          }
          .tm-tg-chip.is-dim:hover {
            opacity: 1;
          }
          .tm-tg-chip-x {
            display: inline-flex; align-items: center; justify-content: center;
            width: 18px; height: 18px; border-radius: 999px;
            border: none; background: transparent; color: inherit;
            font-size: 14px; line-height: 1; padding: 0;
            cursor: pointer; opacity: 0.72;
          }
          .tm-tg-chip-x:hover {
            opacity: 1; background: rgba(255, 255, 255, 0.16);
          }
          .tm-tg-chip-lock {
            display: inline-flex; align-items: center; justify-content: center;
            width: 16px; height: 16px; color: inherit; opacity: 0.65;
            margin-left: 1px; margin-right: 1px; flex-shrink: 0;
          }
          .tm-tg-chip-lock svg { width: 11px; height: 11px; display: block; }

          .tm-btn.is-audio-open {
            border-color: var(--tm-accent);
            background: var(--tm-accent-bg);
            color: var(--tm-accent);
            box-shadow: 0 0 8px rgba(56, 189, 248, 0.35);
          }
          .tm-hose-drawer {
            display: none; position: fixed; top: 52px; right: 12px; z-index: 9990;
            width: min(440px, calc(100vw - 24px));
            height: min(300px, calc(100vh - 96px));
            flex-direction: column;
            background: var(--tm-popover-bg, #0f172a);
            border: 1px solid var(--tm-border);
            border-radius: 12px;
            overflow: hidden;
            box-shadow: 0 18px 42px rgba(0, 0, 0, 0.6);
          }
          .tm-hose-drawer.open { display: flex; }
          .tm-hose-head {
            display: flex; align-items: center; justify-content: space-between;
            gap: 8px; padding: 7px 10px;
            background: var(--tm-pill-bg, rgba(15, 23, 42, 0.92));
            border-bottom: 1px solid var(--tm-border);
            font-size: 0.74rem; font-weight: 700; color: var(--tm-text);
            flex: 0 0 auto;
          }
          .tm-hose-actions {
            display: inline-flex; align-items: center; gap: 6px;
          }
          .tm-hose-btn {
            background: transparent; border: 1px solid var(--tm-border);
            color: var(--tm-muted); border-radius: 6px; padding: 2px 7px;
            font-size: 0.72rem; cursor: pointer; line-height: 1.25;
          }
          .tm-hose-btn:hover { color: var(--tm-text); border-color: var(--tm-accent); }
          .tm-hose-frame {
            flex: 1 1 auto; width: 100%; height: 100%;
            border: none; background: #0a0f1a;
          }

          .tm-call-link,
          .tm-call-link:link,
          .tm-call-link:visited,
          .tm-call-link:hover,
          .tm-call-link:active,
          .tm-call-link:focus-visible {
            color: inherit;
            text-decoration: none;
            font: inherit;
            cursor: pointer;
          }
          .tm-call-link:hover,
          .tm-call-link:focus-visible {
            text-decoration: underline;
            text-underline-offset: 2px;
          }
          .tm-call-link:focus-visible {
            outline: 2px solid var(--tm-accent);
            outline-offset: 2px;
            border-radius: 3px;
          }
          .tm-col-head.primary,
          .tm-col-head.secondary {
            grid-template-columns: minmax(0, 1.3fr) minmax(0, 1.1fr) 9.8ch 4.4ch 4.6ch !important;
          }
          .tm-p-row {
            grid-template-columns: minmax(0, 1.3fr) minmax(0, 1.1fr) 9.8ch 4.4ch 4.6ch !important;
            gap: clamp(5px, 1vw, 10px) !important;
            padding: 5px 8px !important;
            font-size: clamp(0.76rem, 1.25vw, 0.88rem) !important;
            min-width: 0;
            width: 100%;
          }
          .tm-p-row.is-live,
          .tm-s-row.is-live {
            padding-left: 5px !important;
          }
          .tm-p-row > *,
          .tm-s-row > * {
            min-width: 0;
          }
          .tm-p-row .tm-call-cell {
            color: var(--tm-accent) !important;
            filter: brightness(1.08);
            overflow: hidden;
          }
          .tm-p-row .tm-master {
            font-size: inherit !important;
          }
          .tm-p-row .tm-master,
          .tm-p-row .tm-right,
          .tm-s-row .tm-right {
            white-space: nowrap;
          }
          @media (orientation: landscape) {
            .tm-bottom:not(.no-secondary) {
              grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important;
            }
          }
          .tm-s-row {
            grid-template-columns: minmax(0, 1.3fr) minmax(0, 1.1fr) 9.8ch 4.4ch 4.6ch !important;
            gap: clamp(5px, 1vw, 10px) !important;
            padding: 5px 8px !important;
            font-size: clamp(0.76rem, 1.25vw, 0.88rem) !important;
            min-width: 0;
            width: 100%;
          }
          .tm-s-row .tm-call-cell {
            color: var(--tm-live) !important;
            overflow: hidden;
          }
          .tm-p-row:hover,
          .tm-s-row:hover {
            background: var(--tm-accent-bg);
          }
          .tm-talker-card,
          .tm-p-row,
          .tm-s-row {
            cursor: pointer;
            touch-action: manipulation;
          }
          .tm-tg-row-pill,
          .tm-tg-row-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 2px 9px;
            border-radius: 999px;
            border: 1px solid var(--tm-accent);
            background: var(--tm-accent-bg);
            color: var(--tm-accent);
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 0.92em;
            font-weight: 600;
            line-height: 1.25;
            white-space: nowrap;
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
            transition: 0.14s ease;
          }
          .tm-tg-row-pill.is-secondary,
          .tm-tg-row-btn.is-secondary {
            border-color: var(--tm-live);
            background: var(--tm-live-bg);
            color: var(--tm-live);
            cursor: pointer;
          }
          .tm-tg-row-btn.is-secondary:hover {
            filter: brightness(1.18);
            box-shadow: 0 0 8px var(--tm-live-bg);
          }
          @media (min-width: 1920px) and (min-height: 701px) and (orientation: landscape) {
            .tm-brand { font-size: 0.98rem !important; }
            .tm-top-center { font-size: 0.96rem !important; }
            .tm-ui-icon { width: 19px; height: 19px; }
            .tm-p-row, .tm-s-row {
              padding: 7px 10px !important;
              font-size: 0.96rem !important;
            }
          }
          @media (min-width: 2560px) and (min-height: 701px) and (orientation: landscape) {
            .tm-brand { font-size: 1.24rem !important; gap: 6px !important; }
            .tm-top-center { font-size: 1.22rem !important; }
            .tm-ui-icon { width: 24px; height: 24px; }
            .tm-ui-icon-sm { width: 18px; height: 18px; }
            .tm-alert-badge { min-width: 20px; height: 20px; font-size: 0.78rem; }
            .tm-p-row, .tm-s-row {
              padding: 9px 12px !important;
              font-size: 1.15rem !important;
            }
          }
        </style>
        <div class="tm-topbar-wrap">
          <header class="tm-topbar" data-ref="topbar">
            <div class="tm-top-left">
              <div class="tm-brand" style="border-right:none;padding-right:0;">
                <span>((<span class="tm-brand-accent">•</span>))</span>
                <span>TalkMap</span><span class="tm-brand-by">by A65IV</span>
              </div>
            </div>
            <div class="tm-top-right">
              <button class="tm-btn tm-icon-btn" data-ref="listenBtn" type="button" title="Toggle inline Hoseline audio" aria-label="Toggle Hoseline audio">
                <svg class="tm-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
                </svg>
              </button>
              <button class="tm-btn tm-icon-btn tm-menu-btn" data-ref="quickMenuBtn" type="button" title="Themes &amp; Pages" aria-label="Themes and pages" aria-expanded="false" aria-haspopup="dialog">
                <svg class="tm-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="6 7 12 13 18 7"></polyline>
                  <polyline points="6 13 12 19 18 13"></polyline>
                </svg>
              </button>
              <div class="tm-home-meta" data-ref="homeMeta">
                <span data-ref="clock">--:--:--</span>
                <span class="tm-conn-dot" data-ref="connDot"></span>
              </div>
              <button class="tm-btn tm-alert-btn-top tm-icon-btn" data-ref="alertTopBtn" type="button" title="Callsign Alerts" aria-label="Callsign Alerts">
                <svg class="tm-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path>
                  <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                </svg>
                <span class="tm-alert-badge" data-ref="alertTopBadge">0</span>
              </button>
              <button class="tm-btn tm-icon-btn" data-ref="cfgBtn" type="button" title="Configuration" aria-label="Configuration">
                <svg class="tm-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="3"></circle>
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
                </svg>
              </button>
            </div>
          </header>

          <div class="tm-qd-backdrop" data-ref="qdBackdrop">
            <div class="tm-qd-panel" role="dialog" aria-modal="false" aria-label="Themes and pages">
              <div class="tm-qd-view" data-ref="qdMainView">
                <div class="tm-qd-sec">
                  <div class="tm-qd-label">Theme colors</div>
                  <div class="tm-qd-theme-grid" data-ref="qdThemeGrid" role="group" aria-label="Color theme"></div>
                </div>
                <div class="tm-qd-sec-divider"></div>
                <div class="tm-qd-sec">
                  <div class="tm-qd-label">Pages</div>
                  <div class="tm-qd-pages-grid">
                    <a class="tm-qd-page-btn" data-ref="qdNcsLink" href="./ncs.html">
                      <span class="tm-qd-page-copy">
                        <span class="tm-qd-page-title">NCS</span>
                        <span class="tm-qd-page-sub">Net Control Station</span>
                      </span>
                      <svg class="tm-qd-page-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"></path>
                        <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"></path>
                        <circle cx="12" cy="12" r="2"></circle>
                        <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"></path>
                        <path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"></path>
                      </svg>
                    </a>
                    <a class="tm-qd-page-btn" data-ref="qdQslLink" href="./qsl/">
                      <span class="tm-qd-page-copy">
                        <span class="tm-qd-page-title">QSL Retrieval</span>
                        <span class="tm-qd-page-sub">Lookup &amp; download eQSL</span>
                      </span>
                      <svg class="tm-qd-page-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="2" y="4" width="20" height="16" rx="2"></rect>
                        <path d="M6 10h6"></path>
                        <path d="M6 14h4"></path>
                        <rect x="14" y="9" width="4" height="5" rx="1"></rect>
                      </svg>
                    </a>
                    <button class="tm-qd-page-btn" data-ref="qdInfoBtn" type="button">
                      <span class="tm-qd-page-copy">
                        <span class="tm-qd-page-title">Info</span>
                        <span class="tm-qd-page-sub">About TalkMap</span>
                      </span>
                      <svg class="tm-qd-page-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="9"></circle>
                        <line x1="12" y1="11" x2="12" y2="16"></line>
                        <circle cx="12" cy="7.8" r="0.6" fill="currentColor"></circle>
                      </svg>
                    </button>
                  </div>
                </div>
              </div>

              <div class="tm-qd-view" data-ref="qdInfoView" hidden>
                <div class="tm-qd-info-top">
                  <button class="tm-qd-back-btn" data-ref="qdBackBtn" type="button">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <line x1="19" y1="12" x2="5" y2="12"></line>
                      <polyline points="12 19 5 12 12 5"></polyline>
                    </svg>
                    <span>Back</span>
                  </button>
                  <span class="tm-qd-info-meta">TalkMap by A65IV</span>
                </div>
                <div class="tm-qd-info-head">
                  <h2 class="tm-qd-info-title">TalkMap — DMR Dashboard on Steroid</h2>
                  <p class="tm-qd-info-desc">A real-time amateur radio activity monitor and net operations dashboard for BrandMeister DMR and REF030C D-STAR.</p>
                </div>
                <div class="tm-qd-info-grid">
                  <div class="tm-qd-info-card">
                    <svg class="tm-qd-info-card-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
                    </svg>
                    <div class="tm-qd-info-card-title">Live Monitor</div>
                    <div class="tm-qd-info-card-body">Real-time callsign cards, great-circle map arcs, weather, and inline Hoseline audio.</div>
                  </div>
                  <div class="tm-qd-info-card">
                    <svg class="tm-qd-info-card-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"></path>
                      <rect x="9" y="3" width="6" height="4" rx="1"></rect>
                      <path d="M9 12h6"></path>
                      <path d="M9 16h4"></path>
                    </svg>
                    <div class="tm-qd-info-card-title">NCS &amp; Logs</div>
                    <div class="tm-qd-info-card-body">Manage net check-ins, door prize draws, and optional QRZ Logbook sync.</div>
                  </div>
                  <div class="tm-qd-info-card">
                    <svg class="tm-qd-info-card-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <rect x="2" y="4" width="20" height="16" rx="2"></rect>
                      <path d="M6 10h6"></path>
                      <path d="M6 14h4"></path>
                      <rect x="14" y="9" width="4" height="5" rx="1"></rect>
                    </svg>
                    <div class="tm-qd-info-card-title">eQSL Cards</div>
                    <div class="tm-qd-info-card-body">Instant caller lookup and downloadable PNG/JPG confirmation cards.</div>
                  </div>
                </div>
                <div class="tm-qd-info-foot">Built for the amateur radio community · talkmap.net</div>
              </div>
            </div>
          </div>

          <div class="tm-cfg-backdrop" data-ref="cfgBackdrop">
            <div class="tm-cfg-modal" role="dialog" aria-modal="true" aria-label="Configuration">
              <div class="tm-cfg-head">
                <span>Configuration</span>
                <button class="tm-btn tm-icon-btn" data-ref="cfgCloseBtn" type="button" aria-label="Close">
                  <svg class="tm-ui-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
              </div>
              <div class="tm-cfg-field">
                <label for="tmCfgCallsign">My Callsign</label>
                <input id="tmCfgCallsign" class="tm-cfg-input" data-ref="cfgCallsign" type="text" maxlength="12" placeholder="e.g. A65IV" />
              </div>
              <div class="tm-cfg-field">
                <div class="tm-cfg-field-row">
                  <label for="tmCfgGrid">Location (Maidenhead Grid)</label>
                  <button class="tm-btn tm-cfg-detect" data-ref="cfgDetectBtn" type="button">Detect</button>
                </div>
                <input id="tmCfgGrid" class="tm-cfg-input" data-ref="cfgGrid" type="text" maxlength="6" placeholder="e.g. LL75NB" />
                <div class="tm-cfg-geo-status" data-ref="cfgGeoStatus"></div>
              </div>
              <div class="tm-cfg-field">
                <label for="tmCfgLayout">Layout</label>
                <select id="tmCfgLayout" class="tm-cfg-select" data-ref="cfgLayout"></select>
              </div>
              <div class="tm-cfg-field">
                <label>Photo Frame</label>
                <div class="tm-cfg-seg" data-ref="cfgPhotoFrameGroup" role="radiogroup" aria-label="Photo Frame">
                  <button type="button" class="tm-cfg-seg-btn" data-frame="rounded"><span class="tm-cfg-seg-icon rounded" aria-hidden="true"></span>Rounded square</button>
                  <button type="button" class="tm-cfg-seg-btn" data-frame="circle"><span class="tm-cfg-seg-icon circle" aria-hidden="true"></span>Circle</button>
                </div>
              </div>
              <div class="tm-cfg-divider"></div>
              <div class="tm-cfg-section-title">
                <span>QRZ Logbook (Optional)</span>
                <span class="tm-cfg-lb-badge" data-ref="cfgLbBadge" style="display:none">Verified</span>
              </div>
              <div class="tm-cfg-hint" style="margin:-4px 0 9px;line-height:1.35;">Unlock worked-before / NEW badges on live cards and lists, quick QSO logging with duplicate alerts, offline retry queue, and ADIF/CSV export.</div>
              <div class="tm-cfg-field">
                <label for="tmCfgLbKey">Logbook API Key</label>
                <div class="tm-cfg-key-row">
                  <input id="tmCfgLbKey" class="tm-cfg-input tm-cfg-input-secret" data-ref="cfgLbKey" type="password" maxlength="64" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" />
                  <button class="tm-btn tm-cfg-eye-btn" data-ref="cfgLbEyeBtn" type="button" title="Show or hide key" aria-label="Show or hide key">Show</button>
                  <button class="tm-btn" data-ref="cfgLbTestBtn" type="button">Test</button>
                </div>
                <label class="tm-cfg-check-row">
                  <input type="checkbox" data-ref="cfgLbRemember" />
                  <span>Remember key on this device</span>
                </label>
                <div class="tm-cfg-hint">Key is sent only to your QRZ Logbook relay and never stored on the server. Leave unchecked on shared devices.</div>
                <div class="tm-cfg-lb-status" data-ref="cfgLbStatus"></div>
              </div>
              <div data-ref="cfgLbVerifiedBox" style="display:none">
                <div class="tm-cfg-sync-row">
                  <span class="tm-cfg-sync-info" data-ref="cfgLbSyncInfo">Not synced yet</span>
                  <div class="tm-cfg-sync-btns">
                    <button class="tm-btn" data-ref="cfgLbSyncBtn" type="button">Sync</button>
                    <button class="tm-btn" data-ref="cfgLbFullSyncBtn" type="button" title="Clear local log cache and re-sync all QSOs">Full</button>
                  </div>
                </div>
                <div class="tm-cfg-grid-2">
                  <div class="tm-cfg-field">
                    <label for="tmCfgLbBand">Default Band</label>
                    <select id="tmCfgLbBand" class="tm-cfg-select" data-ref="cfgLbBand">
                      <option value="70cm">70cm</option>
                      <option value="2m">2m</option>
                      <option value="23cm">23cm</option>
                      <option value="1.25m">1.25m</option>
                      <option value="6m">6m</option>
                      <option value="10m">10m</option>
                      <option value="20m">20m</option>
                      <option value="40m">40m</option>
                      <option value="">(Blank)</option>
                    </select>
                  </div>
                  <div class="tm-cfg-field">
                    <label for="tmCfgLbMode">Mode</label>
                    <select id="tmCfgLbMode" class="tm-cfg-select" data-ref="cfgLbMode">
                      <option value="auto">Auto (DMR / D-STAR)</option>
                      <option value="DIGITALVOICE:DMR">DIGITALVOICE / DMR</option>
                      <option value="DIGITALVOICE:DSTAR">DIGITALVOICE / DSTAR</option>
                      <option value="DMR">DMR (Legacy)</option>
                      <option value="DSTAR">DSTAR (Legacy)</option>
                    </select>
                  </div>
                </div>
                <div class="tm-cfg-grid-2">
                  <div class="tm-cfg-field">
                    <label for="tmCfgLbFreq">Default Freq (MHz)</label>
                    <input id="tmCfgLbFreq" class="tm-cfg-input" data-ref="cfgLbFreq" type="text" inputmode="decimal" maxlength="14" placeholder="e.g. 438.500" />
                  </div>
                  <div class="tm-cfg-field">
                    <label for="tmCfgLbPwr">TX Power (W)</label>
                    <input id="tmCfgLbPwr" class="tm-cfg-input" data-ref="cfgLbPwr" type="text" inputmode="decimal" maxlength="10" placeholder="e.g. 5" />
                  </div>
                </div>
                <div class="tm-cfg-grid-2">
                  <div class="tm-cfg-field">
                    <label for="tmCfgLbRstSent">Default RST Sent</label>
                    <input id="tmCfgLbRstSent" class="tm-cfg-input" data-ref="cfgLbRstSent" type="text" maxlength="8" placeholder="59" />
                  </div>
                  <div class="tm-cfg-field">
                    <label for="tmCfgLbRstRcvd">Default RST Rcvd</label>
                    <input id="tmCfgLbRstRcvd" class="tm-cfg-input" data-ref="cfgLbRstRcvd" type="text" maxlength="8" placeholder="59" />
                  </div>
                </div>
                <div class="tm-cfg-field">
                  <label for="tmCfgLbCommentPrefix">Comment Prefix</label>
                  <input id="tmCfgLbCommentPrefix" class="tm-cfg-input" data-ref="cfgLbCommentPrefix" type="text" maxlength="100" placeholder="Added before TalkMap (optional)" />
                </div>
                <div class="tm-cfg-sync-row">
                  <span class="tm-cfg-sync-info" data-ref="cfgLbSessionInfo">Logged: 0</span>
                  <div class="tm-cfg-sync-btns">
                    <button class="tm-btn" data-ref="cfgLbRetryBtn" type="button" style="display:none">Retry</button>
                    <button class="tm-btn" data-ref="cfgLbExportBtn" type="button">Export</button>
                  </div>
                </div>
                <div class="tm-cfg-lb-foot">
                  <button class="tm-btn" data-ref="cfgLbDisconnectBtn" type="button">Disconnect &amp; Clear Key</button>
                </div>
              </div>
              <div class="tm-cfg-actions">
                <button class="tm-btn" data-ref="cfgCancelBtn" type="button">Cancel</button>
                <button class="tm-btn active" data-ref="cfgSaveBtn" type="button">Save</button>
              </div>
            </div>
          </div>
        </div>
        <div class="tm-log-backdrop" data-ref="logBackdrop">
          <div class="tm-log-modal" role="dialog" aria-modal="true" aria-label="Log QSO to QRZ">
            <div class="tm-log-hdr">
              <div class="tm-log-hdr-left">
                <span>Log QSO</span>
                <span class="tm-wb-badge" data-ref="logWbBadge" style="display:none"></span>
              </div>
              <button class="tm-btn" data-ref="logCloseBtn" type="button" style="padding:3px 8px;">✕</button>
            </div>
            <div class="tm-log-body">
              <div class="tm-log-banner" data-ref="logDupeBanner" style="display:none"></div>
              <div class="tm-log-kv">
                <span class="tm-log-kv-lbl">Callsign</span>
                <div class="tm-log-call-val">
                  <img class="tm-log-flag" data-ref="logFlag" alt="" style="display:none" />
                  <span class="tm-log-call" data-ref="logCall">—</span>
                </div>
                <span class="tm-log-kv-lbl">Name</span>
                <span class="tm-log-txt" data-ref="logName">—</span>
                <span class="tm-log-kv-lbl">QTH / Grid</span>
                <span class="tm-log-txt" data-ref="logQth">—</span>
                <span class="tm-log-kv-lbl">UTC Date/Time</span>
                <div class="tm-log-time-row">
                  <input class="tm-log-input mono" data-ref="logDate" type="text" inputmode="numeric" maxlength="8" placeholder="YYYYMMDD" aria-label="UTC Date YYYYMMDD" />
                  <input class="tm-log-input mono" data-ref="logTime" type="text" inputmode="numeric" maxlength="4" placeholder="HHMM" aria-label="UTC Time HHMM" />
                  <button class="tm-btn" data-ref="logNowBtn" type="button" style="padding:4px 8px;font-size:0.72rem;" title="Set to current UTC">Now</button>
                </div>
                <span class="tm-log-kv-lbl">Band / Mode</span>
                <div class="tm-log-inline-2">
                  <select class="tm-log-select" data-ref="logBand" aria-label="Band">
                    <option value="70cm">70cm</option>
                    <option value="2m">2m</option>
                    <option value="23cm">23cm</option>
                    <option value="1.25m">1.25m</option>
                    <option value="6m">6m</option>
                    <option value="10m">10m</option>
                    <option value="20m">20m</option>
                    <option value="40m">40m</option>
                    <option value="">(Blank)</option>
                  </select>
                  <select class="tm-log-select" data-ref="logMode" aria-label="Mode">
                    <option value="DIGITALVOICE:DMR">DIGV / DMR</option>
                    <option value="DIGITALVOICE:DSTAR">DIGV / D-STAR</option>
                    <option value="DMR">DMR</option>
                    <option value="DSTAR">DSTAR</option>
                  </select>
                </div>
                <span class="tm-log-kv-lbl">Freq / Power</span>
                <div class="tm-log-inline-2">
                  <input class="tm-log-input mono" data-ref="logFreq" type="text" inputmode="decimal" maxlength="14" placeholder="MHz (opt)" aria-label="Frequency MHz" />
                  <input class="tm-log-input mono" data-ref="logPwr" type="text" inputmode="decimal" maxlength="10" placeholder="Watts (opt)" aria-label="TX Power Watts" />
                </div>
                <span class="tm-log-kv-lbl">RST Rcvd</span>
                <div class="tm-rst-wrap">
                  <div class="tm-vu-meter" data-ref="logRstRcvdMeter" aria-label="RST Received">
                    <button type="button" class="tm-vu-bar green lit" data-rst="51" title="51"></button>
                    <button type="button" class="tm-vu-bar green lit" data-rst="53" title="53"></button>
                    <button type="button" class="tm-vu-bar green lit" data-rst="55" title="55"></button>
                    <button type="button" class="tm-vu-bar red lit" data-rst="57" title="57"></button>
                    <button type="button" class="tm-vu-bar red lit" data-rst="59" title="59"></button>
                  </div>
                  <span class="tm-rst-val" data-ref="logRstRcvdVal">59</span>
                </div>
                <span class="tm-log-kv-lbl">RST Sent</span>
                <div class="tm-rst-wrap">
                  <div class="tm-vu-meter" data-ref="logRstSentMeter" aria-label="RST Sent">
                    <button type="button" class="tm-vu-bar green lit" data-rst="51" title="51"></button>
                    <button type="button" class="tm-vu-bar green lit" data-rst="53" title="53"></button>
                    <button type="button" class="tm-vu-bar green lit" data-rst="55" title="55"></button>
                    <button type="button" class="tm-vu-bar red lit" data-rst="57" title="57"></button>
                    <button type="button" class="tm-vu-bar red lit" data-rst="59" title="59"></button>
                  </div>
                  <span class="tm-rst-val" data-ref="logRstSentVal">59</span>
                </div>
              </div>
              <label style="display:flex;flex-direction:column;gap:4px;">
                <span class="tm-log-kv-lbl">Comments / Remarks</span>
                <textarea class="tm-log-textarea" data-ref="logComment" rows="2" maxlength="300" placeholder="Optional remarks"></textarea>
              </label>
              <div class="tm-log-status" data-ref="logStatus"></div>
            </div>
            <div class="tm-log-ftr">
              <button class="tm-btn" data-ref="logOpenExportBtn" type="button" style="display:none;font-size:0.74rem;padding:5px 10px;">Export</button>
              <div class="tm-log-ftr-right">
                <button class="tm-btn" data-ref="logCancelBtn" type="button">Cancel</button>
                <button class="tm-btn-green" data-ref="logConfirmBtn" type="button">Confirm &amp; Log</button>
              </div>
            </div>
          </div>
        </div>
        <div class="tm-exp-backdrop" data-ref="expBackdrop">
          <div class="tm-log-modal" role="dialog" aria-modal="true" aria-label="Export Logbook" style="width:min(390px,100%);">
            <div class="tm-log-hdr">
              <span>Export TalkMap Log</span>
              <button class="tm-btn" data-ref="expCloseBtn" type="button" style="padding:3px 8px;">✕</button>
            </div>
            <div class="tm-log-body">
              <div class="tm-log-kv-lbl">Format</div>
              <div class="tm-exp-radio-group">
                <label class="tm-exp-radio-lbl"><input type="radio" name="tmExpFmt" value="adi" checked /> ADIF (.adi) — Amateur radio logbooks</label>
                <label class="tm-exp-radio-lbl"><input type="radio" name="tmExpFmt" value="csv" /> CSV (.csv) — Spreadsheets &amp; archives</label>
              </div>
              <div class="tm-log-kv-lbl" style="margin-top:2px;">Include</div>
              <div class="tm-exp-radio-group">
                <label class="tm-exp-radio-lbl"><input type="radio" name="tmExpScope" value="all" checked /> <span data-ref="expScopeAllLbl">All local entries (0)</span></label>
                <label class="tm-exp-radio-lbl"><input type="radio" name="tmExpScope" value="session" /> <span data-ref="expScopeSessLbl">Confirmed to QRZ only (0)</span></label>
                <label class="tm-exp-radio-lbl"><input type="radio" name="tmExpScope" value="pending" /> <span data-ref="expScopePendLbl">Pending retry only (0)</span></label>
              </div>
              <div class="tm-exp-clear-box">
                <label class="tm-cfg-check-row" style="color:var(--tm-muted);">
                  <input type="checkbox" data-ref="expClearChk" />
                  <span>Confirm clearing local TalkMap log (does not delete QRZ.com)</span>
                </label>
                <button class="tm-btn-danger-ghost" data-ref="expClearBtn" type="button" disabled>Clear Local Export Log</button>
              </div>
            </div>
            <div class="tm-log-ftr">
              <div class="tm-log-ftr-right">
                <button class="tm-btn" data-ref="expCancelBtn" type="button">Cancel</button>
                <button class="tm-btn-green" data-ref="expDownloadBtn" type="button">Download</button>
              </div>
            </div>
          </div>
        </div>
        <div class="tm-toast" data-ref="toast" role="status" aria-live="polite"></div>
      `;
    }

    if (slotHero) {
      slotHero.innerHTML = `
        <section class="tm-talker-card" tabindex="0" title="Click or tap to pin to Working card • Double-click or double-tap to open on QRZ.com">
          <div class="tm-card-top">
            <div class="tm-card-left">
              <div class="tm-flag-row" style="align-items:stretch;">
                <img class="tm-flag" data-ref="flag" alt="" style="visibility:hidden">
                <div class="tm-dmrid tm-copy-dmr" data-ref="dmrId" role="button" tabindex="0" title="Click to copy DMR ID" style="display:none;flex-direction:column;justify-content:center;align-items:flex-start;text-align:left;gap:1px;padding:2px 8px;min-width:0;max-width:100%;box-sizing:border-box;">
                  <div data-ref="dmrIdText" style="width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">DMR ID: —</div>
                  <div class="tm-dmrid-sub" data-ref="dmrMaster" style="display:none;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:0.85;"></div>
                </div>
              </div>
              <div class="tm-call-row">
                <div class="tm-callsign" data-ref="callsign">—</div>
                <span class="tm-wb-badge" data-ref="heroWbBadge" style="display:none"></span>
              </div>
              <div class="tm-name tm-name-clickable" data-ref="name">Select a primary TG</div>
            </div>
            <div class="tm-card-right">
              <div class="tm-tg-pill" data-ref="tg">TG —</div>
              <div class="tm-wx-inline" data-ref="wxPill" style="display:none">—</div>
              <div class="tm-talker-time" data-ref="talkerTime">--:--</div>
              <div class="tm-talker-date" data-ref="talkerDate">—</div>
            </div>
          </div>
          <div class="tm-card-bottom">
            <span class="tm-location" data-ref="location">No active TG filter selected.</span>
          </div>
        </section>
        <section class="tm-working-card" data-ref="workingCard" style="display:none" aria-label="Pinned station">
          <button type="button" class="tm-work-close-fab" data-ref="wCloseFab" title="Unpin card" aria-label="Unpin card">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
          <div class="tm-work-wide">
            <div class="tm-work-w-top">
              <div class="tm-work-w-idbar">
                <img class="tm-work-w-flag" data-ref="wFlag" alt="" style="visibility:hidden">
                <div class="tm-work-w-dmr tm-copy-dmr" data-ref="wDmrId" role="button" tabindex="0" title="Click to copy DMR ID" style="display:none;"></div>
              </div>
              <div class="tm-work-w-topright">
                <div class="tm-work-w-wx" data-ref="wWxPill" style="display:none">—</div>
                <div class="tm-work-w-tg" data-ref="wTg">—</div>
              </div>
            </div>
            <div class="tm-work-w-body">
              <div class="tm-work-wide-photo" data-ref="wwAvatar">
                <img data-ref="wwPhoto" alt="" referrerpolicy="no-referrer" style="display:none" />
                <svg data-ref="wwPhotoFallback" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c0-3.2 3.1-5.5 7-5.5s7 2.3 7 5.5"/></svg>
              </div>
              <div class="tm-work-w-mid">
                <div class="tm-work-w-callrow">
                  <a class="tm-work-callsign" data-ref="wCallsign" href="#" target="_blank" rel="noopener noreferrer">—</a>
                  <span class="tm-wb-badge" data-ref="workWbBadge" style="display:none"></span>
                  <span class="tm-work-tx-tag">ON AIR</span>
                </div>
                <div class="tm-work-w-name" data-ref="wName">—</div>
                <div class="tm-work-w-loc" data-ref="wLocation">—</div>
              </div>
              <div class="tm-work-w-clock">
                <div class="tm-work-w-time" data-ref="wTime">--:--</div>
                <div class="tm-work-w-date" data-ref="wDate">—</div>
              </div>
            </div>
          </div>
          <button class="tm-work-log-btn" data-ref="wLogBtn" type="button" title="Log QSO to QRZ Logbook">Log it!</button>
        </section>
      `;
    }

    if (slotPrimary) {
      slotPrimary.innerHTML = `
        <div class="tm-panel-head">
          <div class="tm-head-left">
            <span>● PRIMARY</span>
            <button class="tm-tg-badge" data-ref="primaryBadge" type="button" title="Click to pick TG">TG —</button>
            <button class="tm-tg-badge secondary tm-sec-add-btn" data-ref="secondaryAddBtn" type="button" title="Click to monitor secondary TGs">+ TG(s)</button>
          </div>
        </div>
        <div class="tm-col-head primary" aria-hidden="true">
          <span>Callsign</span>
          <span>Name</span>
          <span>TG</span>
          <span class="tm-right">Dur</span>
          <span class="tm-right">Ago</span>
        </div>
        <div class="tm-list" data-ref="primaryList">
          <div class="tm-empty">Select a primary TG badge to start monitoring.</div>
        </div>
      `;
    }

    if (slotSecondary) {
      slotSecondary.innerHTML = `
        <div class="tm-panel-head">
          <div class="tm-head-left">
            <span>● SECONDARY</span>
            <button class="tm-tg-badge secondary" data-ref="secondaryBadge" type="button" title="Click to toggle secondary TGs">TG(s)</button>
          </div>
        </div>
        <div class="tm-col-head secondary" aria-hidden="true">
          <span>Callsign</span>
          <span>Name</span>
          <span>TG</span>
          <span class="tm-right">Dur</span>
          <span class="tm-right">Ago</span>
        </div>
        <div class="tm-list" data-ref="secondaryList"></div>
      `;
    }

    const tmRoot = root.querySelector('.tm-root');
    const tmBottom = root.querySelector('.tm-bottom');

    const tgPopover = document.createElement('div');
    tgPopover.className = 'tm-tg-popover';
    tgPopover.setAttribute('data-ref', 'tgPopover');
    tgPopover.innerHTML = `
      <div class="tm-tg-pop-meta">
        <span data-ref="tgPopTitle">Primary TG</span>
        <button type="button" class="tm-tg-pop-close" data-ref="tgPopClose" aria-label="Close">✕</button>
      </div>
      <div class="tm-tg-add-row">
        <input type="text" inputmode="numeric" class="tm-tg-input tm-tg-input-num" data-ref="tgNumInput" placeholder="TG #" autocomplete="off" />
        <input type="text" class="tm-tg-input tm-tg-input-label" data-ref="tgLabelInput" placeholder="Label / description" autocomplete="off" />
        <button type="button" class="tm-tg-add-btn" data-ref="tgAddBtn">Add</button>
      </div>
      <div class="tm-tg-chips" data-ref="tgPopGrid"></div>
    `;
    (tmBottom || slotPrimary || root).appendChild(tgPopover);

    const hoseDrawer = document.createElement('div');
    hoseDrawer.className = 'tm-hose-drawer';
    hoseDrawer.setAttribute('data-ref', 'hoseDrawer');
    hoseDrawer.innerHTML = `
      <div class="tm-hose-head">
        <span data-ref="hoseTitle">Hoseline</span>
        <div class="tm-hose-actions">
          <button type="button" class="tm-hose-btn tm-icon-btn" data-ref="hosePopout" title="Open in separate window" aria-label="Pop out Hoseline">
            <svg class="tm-ui-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
              <polyline points="15 3 21 3 21 9"></polyline>
              <line x1="10" y1="14" x2="21" y2="3"></line>
            </svg>
          </button>
          <button type="button" class="tm-hose-btn tm-icon-btn" data-ref="hoseClose" title="Close audio player" aria-label="Close">
            <svg class="tm-ui-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
      </div>
      <iframe class="tm-hose-frame" data-ref="hoseFrame" allow="autoplay" referrerpolicy="no-referrer" title="BrandMeister Hoseline Audio"></iframe>
    `;
    (tmRoot || root).appendChild(hoseDrawer);

    const r = (name) => root.querySelector(`[data-ref="${name}"]`);
    const topbarEl = r('topbar');
    const quickMenuBtn = r('quickMenuBtn');
    const qdBackdrop = r('qdBackdrop');
    const qdMainView = r('qdMainView');
    const qdInfoView = r('qdInfoView');
    const qdThemeGrid = r('qdThemeGrid');
    const qdInfoBtn = r('qdInfoBtn');
    const qdBackBtn = r('qdBackBtn');
    const myCallsignBadge = r('myCallsignBadge');
    const listenBtn = r('listenBtn');
    const alertTopBtn = r('alertTopBtn');
    const alertTopBadge = r('alertTopBadge');
    const cfgBtn = r('cfgBtn');
    const cfgBackdrop = r('cfgBackdrop');
    const cfgCloseBtn = r('cfgCloseBtn');
    const cfgCancelBtn = r('cfgCancelBtn');
    const cfgSaveBtn = r('cfgSaveBtn');
    const cfgDetectBtn = r('cfgDetectBtn');
    const cfgGeoStatus = r('cfgGeoStatus');
    const cfgCallsign = r('cfgCallsign');
    const cfgGrid = r('cfgGrid');
    const cfgLayout = r('cfgLayout');
    const cfgPhotoFrameGroup = r('cfgPhotoFrameGroup');
    const cfgLbKey = r('cfgLbKey');
    const cfgLbEyeBtn = r('cfgLbEyeBtn');
    const cfgLbTestBtn = r('cfgLbTestBtn');
    const cfgLbRemember = r('cfgLbRemember');
    const cfgLbStatus = r('cfgLbStatus');
    const cfgLbBadge = r('cfgLbBadge');
    const cfgLbVerifiedBox = r('cfgLbVerifiedBox');
    const cfgLbSyncInfo = r('cfgLbSyncInfo');
    const cfgLbSyncBtn = r('cfgLbSyncBtn');
    const cfgLbFullSyncBtn = r('cfgLbFullSyncBtn');
    const cfgLbBand = r('cfgLbBand');
    const cfgLbMode = r('cfgLbMode');
    const cfgLbFreq = r('cfgLbFreq');
    const cfgLbPwr = r('cfgLbPwr');
    const cfgLbRstSent = r('cfgLbRstSent');
    const cfgLbRstRcvd = r('cfgLbRstRcvd');
    const cfgLbCommentPrefix = r('cfgLbCommentPrefix');
    const cfgLbSessionInfo = r('cfgLbSessionInfo');
    const cfgLbRetryBtn = r('cfgLbRetryBtn');
    const cfgLbExportBtn = r('cfgLbExportBtn');
    const cfgLbDisconnectBtn = r('cfgLbDisconnectBtn');
    const wLogBtn = r('wLogBtn');
    const logBackdrop = r('logBackdrop');
    const logCloseBtn = r('logCloseBtn');
    const logCancelBtn = r('logCancelBtn');
    const logConfirmBtn = r('logConfirmBtn');
    const logOpenExportBtn = r('logOpenExportBtn');
    const logWbBadge = r('logWbBadge');
    const logDupeBanner = r('logDupeBanner');
    const logFlag = r('logFlag');
    const logCall = r('logCall');
    const logName = r('logName');
    const logQth = r('logQth');
    const logDate = r('logDate');
    const logTime = r('logTime');
    const logNowBtn = r('logNowBtn');
    const logBand = r('logBand');
    const logMode = r('logMode');
    const logFreq = r('logFreq');
    const logPwr = r('logPwr');
    const logRstRcvdMeter = r('logRstRcvdMeter');
    const logRstRcvdVal = r('logRstRcvdVal');
    const logRstSentMeter = r('logRstSentMeter');
    const logRstSentVal = r('logRstSentVal');
    const logComment = r('logComment');
    const logStatus = r('logStatus');
    const expBackdrop = r('expBackdrop');
    const expCloseBtn = r('expCloseBtn');
    const expCancelBtn = r('expCancelBtn');
    const expDownloadBtn = r('expDownloadBtn');
    const expScopeAllLbl = r('expScopeAllLbl');
    const expScopeSessLbl = r('expScopeSessLbl');
    const expScopePendLbl = r('expScopePendLbl');
    const expClearChk = r('expClearChk');
    const expClearBtn = r('expClearBtn');
    const toastEl = r('toast');
    let toastTimer = null;
    let logAutoCloseTimer = null;
    let logTargetPinned = null;
    let logRstRcvd = '59';
    let logRstSent = '59';
    const RST_ORDER = ['51', '53', '55', '57', '59'];
    let pendingPhotoFrame = 'rounded';
    const primaryBadge = r('primaryBadge');
    const secondaryBadge = r('secondaryBadge');
    const secondaryAddBtn = r('secondaryAddBtn');
    const tgPopTitle = tgPopover.querySelector('[data-ref="tgPopTitle"]');
    const tgPopClose = tgPopover.querySelector('[data-ref="tgPopClose"]');
    const tgNumInput = tgPopover.querySelector('[data-ref="tgNumInput"]');
    const tgLabelInput = tgPopover.querySelector('[data-ref="tgLabelInput"]');
    const tgAddBtn = tgPopover.querySelector('[data-ref="tgAddBtn"]');
    const tgPopGrid = tgPopover.querySelector('[data-ref="tgPopGrid"]');
    let lastTgPopSig = '';
    let lastPrimaryAnchor = primaryBadge;
    let lastSecAnchor = secondaryBadge;
    const hoseTitle = hoseDrawer.querySelector('[data-ref="hoseTitle"]');
    const hoseFrame = hoseDrawer.querySelector('[data-ref="hoseFrame"]');
    const hosePopout = hoseDrawer.querySelector('[data-ref="hosePopout"]');
    const hoseClose = hoseDrawer.querySelector('[data-ref="hoseClose"]');
    let hoseOpen = false;
    let hoseLoadedTg = '';

    let activePanelTab = 'primary';
    let panelTabsEl = null;
    let tabPrimaryBtn = null;
    let tabSecondaryBtn = null;
    let tabPrimaryBadge = null;
    let tabSecondaryBadge = null;

    function syncPanelTabs() {
      if (!tmBottom) return;
      tmBottom.setAttribute('data-active-tab', activePanelTab);
      if (tabPrimaryBtn) {
        const isActive = activePanelTab === 'primary';
        tabPrimaryBtn.classList.toggle('active', isActive);
        tabPrimaryBtn.setAttribute('aria-selected', String(isActive));
      }
      if (tabSecondaryBtn) {
        const isActive = activePanelTab === 'secondary';
        tabSecondaryBtn.classList.toggle('active', isActive);
        tabSecondaryBtn.setAttribute('aria-selected', String(isActive));
      }
    }

    const onPanelTabClick = (e) => {
      if (e.target.closest('.tm-tab-pill')) return;
      const tab = e.target.closest('[data-tab]');
      if (!tab) return;
      const next = tab.getAttribute('data-tab');
      if (next === 'primary' || next === 'secondary') {
        activePanelTab = next;
        syncPanelTabs();
      }
    };

    const onPanelTabKeyDown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target && e.target.closest && e.target.closest('.tm-tab-pill')) return;
      const tab = e.target && e.target.closest ? e.target.closest('[data-tab]') : null;
      if (!tab) return;
      e.preventDefault();
      const next = tab.getAttribute('data-tab');
      if (next === 'primary' || next === 'secondary') {
        activePanelTab = next;
        syncPanelTabs();
      }
    };

    if (tmBottom) {
      panelTabsEl = document.createElement('div');
      panelTabsEl.className = 'tm-panel-tabs';
      panelTabsEl.setAttribute('role', 'tablist');
      panelTabsEl.setAttribute('data-ref', 'panelTabs');
      panelTabsEl.innerHTML =
        `<div class="tm-panel-tab active" role="tab" tabindex="0" aria-selected="true" data-tab="primary">` +
          `<span class="tm-tab-dot" aria-hidden="true"></span>` +
          `<span class="tm-tab-title">PRIMARY</span>` +
          `<button class="tm-tg-badge tm-tab-pill" data-ref="tabPrimaryBadge" type="button" title="Click to pick primary TG">TG —</button>` +
        `</div>` +
        `<div class="tm-panel-tab" role="tab" tabindex="0" aria-selected="false" data-tab="secondary">` +
          `<span class="tm-tab-dot" aria-hidden="true"></span>` +
          `<span class="tm-tab-title" data-ref="tabSecLabel">SECONDARY</span>` +
          `<button class="tm-tg-badge secondary tm-tab-pill" data-ref="tabSecondaryBadge" type="button" title="Click to toggle secondary TGs">TG(s)</button>` +
        `</div>`;
      tmBottom.prepend(panelTabsEl);
      tabPrimaryBtn = panelTabsEl.querySelector('[data-tab="primary"]');
      tabSecondaryBtn = panelTabsEl.querySelector('[data-tab="secondary"]');
      tabPrimaryBadge = panelTabsEl.querySelector('[data-ref="tabPrimaryBadge"]');
      tabSecondaryBadge = panelTabsEl.querySelector('[data-ref="tabSecondaryBadge"]');
      panelTabsEl.addEventListener('click', onPanelTabClick);
      panelTabsEl.addEventListener('keydown', onPanelTabKeyDown);
      syncPanelTabs();
    }

    function syncTopAlertBadge() {
      if (!alertTopBadge) return;
      if (window.TalkMapAlert && typeof window.TalkMapAlert.getConfig === 'function') {
        const ac = window.TalkMapAlert.getConfig();
        const count = Array.isArray(ac.watchlist) ? ac.watchlist.length : 0;
        alertTopBadge.textContent = String(count);
        alertTopBadge.classList.toggle('is-on', Boolean(ac.enabled && count > 0));
      }
    }

    function setGeoStatus(msg, isErr = false) {
      if (!cfgGeoStatus) return;
      cfgGeoStatus.textContent = msg || '';
      cfgGeoStatus.classList.toggle('is-error', Boolean(isErr));
    }

    function getVisibleAnchor(mode) {
      if (mode !== 'secondary') {
        if (lastPrimaryAnchor && lastPrimaryAnchor.offsetParent !== null) return lastPrimaryAnchor;
        if (tabPrimaryBadge && tabPrimaryBadge.offsetParent !== null) return tabPrimaryBadge;
        return primaryBadge || tabPrimaryBadge;
      }
      if (lastSecAnchor && lastSecAnchor.offsetParent !== null) return lastSecAnchor;
      if (tabSecondaryBadge && tabSecondaryBadge.offsetParent !== null) return tabSecondaryBadge;
      if (secondaryBadge && secondaryBadge.offsetParent !== null) return secondaryBadge;
      if (secondaryAddBtn && secondaryAddBtn.offsetParent !== null) return secondaryAddBtn;
      return secondaryBadge || secondaryAddBtn || tabSecondaryBadge;
    }

    function positionPopover(anchorEl) {
      if (!anchorEl || !tgPopover) return;
      const rect = anchorEl.getBoundingClientRect();
      const popWidth = Math.min(440, window.innerWidth - 24);
      const popHeight = tgPopover.offsetHeight || 200;
      const left = Math.max(12, Math.min(window.innerWidth - popWidth - 12, Math.round(rect.left)));
      const aboveTop = rect.top - popHeight - 8;
      const top = aboveTop >= 12
        ? Math.round(aboveTop)
        : Math.max(12, Math.min(window.innerHeight - popHeight - 12, Math.round(rect.bottom + 8)));
      tgPopover.style.left = `${left}px`;
      tgPopover.style.top = `${top}px`;
    }

    function formatChipLabel(ch) {
      const tg = String((ch && ch.tg) || '').trim();
      const label = String((ch && ch.label) || '').trim();
      if (!tg) return '';
      if (!isNumericTg(tg)) return label || tg;
      if (!label) return `TG ${tg}`;
      if (new RegExp(`\\b${tg}\\b`).test(label)) return label;
      return `${label} (${tg})`;
    }

    function renderPopoverGrid(s, forceReposition = false) {
      if (!tgPopover || !tgPopGrid || !openPicker) return;
      const slots = Array.isArray(s.channels) ? s.channels : [];
      const isSecMode = openPicker === 'secondary';
      if (tgPopTitle) {
        tgPopTitle.textContent = isSecMode
          ? `Secondary TGs (${s.secondaryTgs.length} active)`
          : `Primary TG${s.primaryTg ? ` (active: ${formatPrimaryPillLabel(s.primaryTg)})` : ''}`;
      }

      const nextSig = `${openPicker}|${s.primaryTg || ''}|${(s.secondaryTgs || []).join(',')}|` +
        slots.map(ch => `${ch.tg}:${ch.label}:${ch.locked ? 1 : 0}`).join(';');
      if (lastTgPopSig !== nextSig) {
        lastTgPopSig = nextSig;
        if (!slots.length) {
          tgPopGrid.innerHTML = `<span class="tm-tg-chips-empty">No TGs added yet. Enter a TG # and label above.</span>`;
        } else {
          tgPopGrid.innerHTML = slots.map(ch => {
            const text = escHtml(formatChipLabel(ch));
            const tg = escHtml(ch.tg);
            const isLocked = Boolean(ch.locked);
            const cls = isSecMode
              ? (s.secondaryTgs.includes(ch.tg) ? ' is-secondary' : ' is-dim')
              : (s.primaryTg === ch.tg ? ' is-primary' : '');
            const title = isSecMode
              ? `Click to toggle monitoring ${text}`
              : `Click to select ${text}`;
            const tail = isLocked
              ? `<span class="tm-tg-chip-lock" title="Built-in channel (cannot be removed)" aria-label="Built-in channel"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>`
              : `<button type="button" class="tm-tg-chip-x" data-remove-tg="${tg}" title="Remove ${tg}" aria-label="Remove ${tg}">×</button>`;
            return `<span class="tm-tg-chip${cls}" data-tg-chip="${tg}" role="button" tabindex="0" title="${title}">` +
              `<span>${text}</span>${tail}` +
            `</span>`;
          }).join('');
        }
        requestAnimationFrame(() => {
          positionPopover(getVisibleAnchor(isSecMode ? 'secondary' : 'primary'));
        });
      } else if (forceReposition) {
        requestAnimationFrame(() => {
          positionPopover(getVisibleAnchor(isSecMode ? 'secondary' : 'primary'));
        });
      }
    }

    const onAddTgSubmit = () => {
      if (!tgNumInput || !tgLabelInput) return;
      const digits = String(tgNumInput.value || '').replace(/\D+/g, '');
      if (!digits) {
        tgNumInput.focus();
        return;
      }
      const label = String(tgLabelInput.value || '').trim();
      if (typeof api.addChannel === 'function') {
        api.addChannel(digits, label);
      }
      tgNumInput.value = '';
      tgLabelInput.value = '';
      lastTgPopSig = '';
      renderPopoverGrid(api.getState(), true);
      tgNumInput.focus();
    };

    const onTgPopInputKeyDown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onAddTgSubmit();
      }
    };

    const onTgPopClose = (e) => {
      e.stopPropagation();
      openPicker = null;
      tgPopover.classList.remove('open');
    };

    const onTgPopGridClick = (e) => {
      const remBtn = e.target.closest('[data-remove-tg]');
      if (remBtn) {
        e.stopPropagation();
        const tg = remBtn.getAttribute('data-remove-tg');
        if (tg && typeof api.removeChannel === 'function') {
          api.removeChannel(tg);
        }
        lastTgPopSig = '';
        renderPopoverGrid(api.getState(), true);
        return;
      }
      const chip = e.target.closest('[data-tg-chip]');
      if (!chip) return;
      e.stopPropagation();
      const tg = chip.getAttribute('data-tg-chip');
      if (!tg) return;
      if (openPicker === 'secondary') {
        api.toggleSecondaryTg(tg);
      } else {
        api.setPrimaryTg(tg);
        openPicker = null;
        tgPopover.classList.remove('open');
      }
    };

    const onTgPopGridKeyDown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('[data-remove-tg]')) return;
      const chip = e.target.closest('[data-tg-chip]');
      if (!chip) return;
      e.preventDefault();
      chip.click();
    };

    const onPrimaryBadgeClick = (e) => {
      e.stopPropagation();
      if (!tgPopover) return;
      lastPrimaryAnchor = e.currentTarget;
      if (openPicker === 'primary') {
        openPicker = null;
        tgPopover.classList.remove('open');
      } else {
        openPicker = 'primary';
        editingSlot = null;
        lastTgPopSig = '';
        tgPopover.classList.add('open');
        renderPopoverGrid(api.getState(), true);
      }
    };

    const onSecondaryBadgeClick = (e) => {
      e.stopPropagation();
      if (!tgPopover) return;
      lastSecAnchor = e.currentTarget;
      if (openPicker === 'secondary') {
        openPicker = null;
        tgPopover.classList.remove('open');
      } else {
        openPicker = 'secondary';
        editingSlot = null;
        lastTgPopSig = '';
        tgPopover.classList.add('open');
        renderPopoverGrid(api.getState(), true);
      }
    };

    const onDocClick = (e) => {
      if (!openPicker || !tgPopover) return;
      const path = e.composedPath();
      const inside = path.includes(tgPopover) ||
        (primaryBadge && path.includes(primaryBadge)) ||
        (tabPrimaryBadge && path.includes(tabPrimaryBadge)) ||
        (secondaryBadge && path.includes(secondaryBadge)) ||
        (tabSecondaryBadge && path.includes(tabSecondaryBadge)) ||
        (secondaryAddBtn && path.includes(secondaryAddBtn));
      if (!inside && !editingSlot) {
        openPicker = null;
        tgPopover.classList.remove('open');
      }
    };

    const syncHoseDrawer = (tg) => {
      const cleanTg = String(tg || '').trim();
      const canHose = isNumericTg(cleanTg);
      if (listenBtn) {
        listenBtn.style.opacity = canHose ? '' : '0.45';
        listenBtn.title = canHose
          ? 'Toggle inline Hoseline audio'
          : 'Hoseline audio is only available for BrandMeister DMR TGs';
      }
      if (hoseTitle) {
        hoseTitle.textContent = cleanTg ? `Hoseline • ${formatPrimaryPillLabel(cleanTg)}` : 'Hoseline';
      }
      if (!canHose && hoseOpen) {
        closeHoseDrawer();
        return;
      }
      if (!hoseOpen || !hoseFrame) return;
      if (cleanTg && hoseLoadedTg !== cleanTg) {
        hoseLoadedTg = cleanTg;
        hoseFrame.src = `https://hose.brandmeister.network/#/player/${encodeURIComponent(cleanTg)}`;
      }
    };
    const closeHoseDrawer = () => {
      hoseOpen = false;
      hoseLoadedTg = '';
      if (hoseDrawer) hoseDrawer.classList.remove('open');
      if (listenBtn) listenBtn.classList.remove('is-audio-open');
      if (hoseFrame) hoseFrame.src = 'about:blank';
    };
    const onListen = () => {
      if (hoseOpen) {
        closeHoseDrawer();
        return;
      }
      const tg = String((state && state.primaryTg) || '').trim();
      if (!tg || !isNumericTg(tg)) return;
      hoseOpen = true;
      if (hoseDrawer) hoseDrawer.classList.add('open');
      if (listenBtn) listenBtn.classList.add('is-audio-open');
      syncHoseDrawer(tg);
    };
    const onHosePopout = () => {
      const tg = String((state && state.primaryTg) || '').trim();
      if (!tg || !isNumericTg(tg)) return;
      closeHoseDrawer();
      api.openHoseline(tg);
    };
    const THEME_SWATCHES = {
      dark:      { label: 'Dark',      bg: '#1b1c1f', accent: '#7dd3fc', text: '#f4f4f5', border: 'rgba(212,212,216,0.28)' },
      bright:    { label: 'Bright',    bg: '#ffffff', accent: '#1d4ed8', text: '#0b1220', border: 'rgba(29,78,216,0.32)' },
      light:     { label: 'Light',     bg: '#eef2f6', accent: '#0284c7', text: '#0f172a', border: 'rgba(15,23,42,0.22)' },
      slate:     { label: 'Slate',     bg: '#1e293b', accent: '#60a5fa', text: '#f8fafc', border: 'rgba(203,213,225,0.28)' },
      blue:      { label: 'Blue',      bg: '#0a1628', accent: '#38bdf8', text: '#f1f5f9', border: 'rgba(148,163,184,0.30)' },
      amber:     { label: 'Amber',     bg: '#26170a', accent: '#fbbf24', text: '#fef3c7', border: 'rgba(251,191,36,0.38)' },
      green:     { label: 'Green',     bg: '#0a2a1a', accent: '#4ade80', text: '#e8fdf0', border: 'rgba(74,222,128,0.36)' },
      colorful:  { label: 'Colorful',  bg: '#35155d', accent: '#f472b6', text: '#fdf4ff', border: 'rgba(244,114,182,0.45)' },
      grayscale: { label: 'Grayscale', bg: '#222222', accent: '#d4d4d4', text: '#f2f2f2', border: 'rgba(200,200,200,0.32)' },
    };
    let qdOpen = false;
    let qdHideTimer = null;

    const syncQdTop = () => {
      if (!qdBackdrop || !topbarEl) return;
      const rect = topbarEl.getBoundingClientRect();
      const topPx = Math.max(0, Math.round(rect.bottom + 2));
      qdBackdrop.style.setProperty('--tm-qd-top', `${topPx}px`);
    };
    const setQdView = (view) => {
      const showInfo = view === 'info';
      if (qdMainView) qdMainView.hidden = showInfo;
      if (qdInfoView) qdInfoView.hidden = !showInfo;
    };
    const closeQuickMenu = () => {
      if (!qdOpen || !qdBackdrop) return;
      qdOpen = false;
      qdBackdrop.classList.remove('is-visible');
      if (quickMenuBtn) {
        quickMenuBtn.classList.remove('is-open');
        quickMenuBtn.setAttribute('aria-expanded', 'false');
      }
      if (qdHideTimer) clearTimeout(qdHideTimer);
      qdHideTimer = setTimeout(() => {
        if (!qdOpen && qdBackdrop) {
          qdBackdrop.classList.remove('open');
          setQdView('main');
        }
      }, 190);
    };
    const openQuickMenu = () => {
      if (!qdBackdrop) return;
      if (qdHideTimer) { clearTimeout(qdHideTimer); qdHideTimer = null; }
      if (hoseOpen) closeHoseDrawer();
      setQdView('main');
      syncQdTop();
      qdOpen = true;
      qdBackdrop.classList.add('open');
      if (quickMenuBtn) {
        quickMenuBtn.classList.add('is-open');
        quickMenuBtn.setAttribute('aria-expanded', 'true');
      }
      requestAnimationFrame(() => {
        if (qdOpen && qdBackdrop) qdBackdrop.classList.add('is-visible');
      });
    };
    const onQuickMenuToggle = () => {
      if (qdOpen) closeQuickMenu();
      else openQuickMenu();
    };
    const onQdBackdropClick = (e) => {
      if (e.target === qdBackdrop) closeQuickMenu();
    };
    const onQdInfoClick = () => setQdView('info');
    const onQdBackClick = () => setQdView('main');
    const onQdThemeGridClick = (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-theme-val]') : null;
      if (!btn) return;
      const val = String(btn.getAttribute('data-theme-val') || '').trim().toLowerCase();
      if (!val) return;
      const host = root.host || document.getElementById('tmHost');
      if (host && host.setAttribute) host.setAttribute('data-theme', val);
      if (typeof api.setTheme === 'function') api.setTheme(val);
      if (qdThemeGrid) {
        qdThemeGrid.querySelectorAll('[data-theme-val]').forEach((el) => {
          const active = el.getAttribute('data-theme-val') === val;
          el.classList.toggle('is-active', active);
          el.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      }
    };
    const onAlertTopClick = () => {
      closeQuickMenu();
      if (window.TalkMapAlert && typeof window.TalkMapAlert.openConfig === 'function') {
        window.TalkMapAlert.openConfig();
      }
    };

    const onDetectGrid = () => {
      if (!navigator.geolocation) {
        setGeoStatus('Geolocation is not supported in this browser.', true);
        return;
      }
      const svc = window.__tmServicesV2;
      const converter = (svc && typeof svc.latLonToMaidenhead === 'function')
        ? svc.latLonToMaidenhead
        : fallbackLatLonToMaidenhead;

      if (cfgDetectBtn) cfgDetectBtn.disabled = true;
      setGeoStatus('Detecting location…');

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          const grid = converter(latitude, longitude);
          if (cfgGrid && grid) {
            cfgGrid.value = grid;
            setGeoStatus(`Detected ${grid} (${latitude.toFixed(3)}, ${longitude.toFixed(3)})`);
          } else {
            setGeoStatus('Could not compute grid from coordinates.', true);
          }
          if (cfgDetectBtn) cfgDetectBtn.disabled = false;
        },
        (err) => {
          const msg =
            err.code === 1 ? 'Location permission denied.' :
            err.code === 2 ? 'Position unavailable.' :
            err.code === 3 ? 'Location request timed out.' :
            'Failed to detect location.';
          setGeoStatus(msg, true);
          if (cfgDetectBtn) cfgDetectBtn.disabled = false;
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    };

    const syncPhotoFrameSeg = () => {
      if (!cfgPhotoFrameGroup) return;
      cfgPhotoFrameGroup.querySelectorAll('[data-frame]').forEach((btn) => {
        const isActive = btn.getAttribute('data-frame') === pendingPhotoFrame;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-checked', String(isActive));
      });
    };
    const onPhotoFrameSegClick = (e) => {
      const btn = e.target.closest('[data-frame]');
      if (!btn) return;
      pendingPhotoFrame = btn.getAttribute('data-frame') === 'circle' ? 'circle' : 'rounded';
      syncPhotoFrameSeg();
    };
    const syncLogbookCfgUi = (s) => {
      const lb = (s && s.logbook) || null;
      const isVerified = Boolean(lb && lb.verified);
      if (tmRoot) tmRoot.setAttribute('data-logbook', isVerified ? '1' : '0');
      if (cfgLbBadge) cfgLbBadge.style.display = isVerified ? 'inline-flex' : 'none';
      if (cfgLbVerifiedBox) cfgLbVerifiedBox.style.display = isVerified ? 'block' : 'none';
      if (cfgLbTestBtn) {
        cfgLbTestBtn.disabled = Boolean(lb && lb.checking);
        cfgLbTestBtn.textContent = (lb && lb.checking) ? 'Testing…' : (isVerified ? 'Re-test' : 'Test & Connect');
      }
      if (cfgLbStatus && lb) {
        if (lb.checking) {
          cfgLbStatus.textContent = 'Testing QRZ Logbook key…';
          cfgLbStatus.className = 'tm-cfg-lb-status';
        } else if (lb.error) {
          cfgLbStatus.textContent = lb.error;
          cfgLbStatus.className = 'tm-cfg-lb-status is-error';
        } else if (isVerified) {
          const callLabel = lb.callsign ? ` (${lb.callsign})` : '';
          const parts = [`Connected${callLabel}`];
          if (lb.bookName) parts.push(lb.bookName);
          const qCnt = Number(lb.qsoCount || 0);
          const cfCnt = Number(lb.confirmedCount || 0);
          const dxCnt = Number(lb.dxccCount || 0);
          if (qCnt > 0) {
            parts.push(`${qCnt.toLocaleString()} QSOs`);
          } else {
            if (cfCnt > 0) parts.push(`${cfCnt.toLocaleString()} confirmed`);
            if (dxCnt > 0) parts.push(`${dxCnt.toLocaleString()} DXCC`);
            if (cfCnt === 0 && dxCnt === 0) parts.push('0 QSOs');
          }
          cfgLbStatus.textContent = parts.join(' • ');
          cfgLbStatus.className = 'tm-cfg-lb-status is-ok';
        } else {
          cfgLbStatus.textContent = '';
          cfgLbStatus.className = 'tm-cfg-lb-status';
        }
      }
      if (cfgLbSyncBtn) cfgLbSyncBtn.disabled = Boolean(lb && lb.syncing);
      if (cfgLbFullSyncBtn) cfgLbFullSyncBtn.disabled = Boolean(lb && lb.syncing);
      if (cfgLbSyncInfo && lb) {
        if (lb.syncing) {
          const p = Number(lb.syncProgress || 0).toLocaleString();
          cfgLbSyncInfo.textContent = `Syncing QSOs… ${p}`;
          cfgLbSyncInfo.className = 'tm-cfg-sync-info';
        } else if (lb.syncError) {
          cfgLbSyncInfo.textContent = lb.syncError;
          cfgLbSyncInfo.className = 'tm-cfg-sync-info is-err';
        } else if (lb.syncedCount > 0 || lb.lastSyncMs > 0) {
          const qCnt = Number(lb.syncedCount || 0).toLocaleString();
          const uCnt = Number(lb.uniqueCalls || 0).toLocaleString();
          cfgLbSyncInfo.textContent = `Indexed ${qCnt} QSOs • ${uCnt} calls`;
          cfgLbSyncInfo.className = 'tm-cfg-sync-info';
        } else {
          cfgLbSyncInfo.textContent = 'Ready to sync';
          cfgLbSyncInfo.className = 'tm-cfg-sync-info';
        }
      }
      if (lb) {
        const sCnt = Number(lb.sessionCount || 0);
        const pCnt = Number(lb.pendingCount || 0);
        if (cfgLbSessionInfo) {
          const parts = [`Logged: ${sCnt}`];
          if (pCnt > 0) parts.push(`<span class="tm-cfg-pend-tag">${pCnt} pending</span>`);
          cfgLbSessionInfo.innerHTML = parts.join(' • ');
        }
        if (cfgLbRetryBtn) {
          cfgLbRetryBtn.style.display = pCnt > 0 ? 'inline-flex' : 'none';
          cfgLbRetryBtn.disabled = Boolean(lb.retrying);
          cfgLbRetryBtn.textContent = lb.retrying ? 'Retrying…' : 'Retry';
        }
        if (cfgLbExportBtn) {
          cfgLbExportBtn.disabled = (sCnt + pCnt) === 0;
        }
        if (logOpenExportBtn) {
          logOpenExportBtn.style.display = (sCnt + pCnt) > 0 ? 'inline-flex' : 'none';
        }
      }
    };

    const showToast = (msg, tone) => {
      if (!toastEl) return;
      if (toastTimer) clearTimeout(toastTimer);
      toastEl.textContent = msg;
      toastEl.className = `tm-toast open${tone ? ` is-${tone}` : ''}`;
      toastTimer = setTimeout(() => {
        if (toastEl) toastEl.classList.remove('open');
        toastTimer = null;
      }, 2600);
    };

    const fmtUtcParts = (ms) => {
      const d = new Date(ms || Date.now());
      const p2 = (n) => String(n).padStart(2, '0');
      return {
        date: `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}`,
        time: `${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}`
      };
    };

    const setRstVuMeter = (meterEl, valEl, rawVal) => {
      const cleaned = String(rawVal || '59').trim();
      const chosen = RST_ORDER.includes(cleaned) ? cleaned : '59';
      const idx = RST_ORDER.indexOf(chosen);
      if (meterEl) {
        meterEl.querySelectorAll('.tm-vu-bar').forEach((bar, i) => {
          bar.classList.toggle('lit', i <= idx);
        });
      }
      if (valEl) valEl.textContent = chosen;
      return chosen;
    };

    const parseModePair = (val) => {
      const v = String(val || 'DIGITALVOICE:DMR');
      if (v.includes(':')) {
        const [mode, submode] = v.split(':');
        return { mode, submode };
      }
      return { mode: v, submode: '' };
    };

    const updateLogDupeBanner = () => {
      if (!logDupeBanner || !logTargetPinned) return;
      if (typeof api.checkQsoDupe !== 'function') {
        logDupeBanner.style.display = 'none';
        return;
      }
      const dateDigits = logDate ? logDate.value.replace(/\D/g, '').slice(0, 8) : '';
      const mp = parseModePair(logMode ? logMode.value : 'DIGITALVOICE:DMR');
      const bandVal = logBand ? logBand.value : '';
      const check = api.checkQsoDupe(logTargetPinned.call, bandVal, mp.submode || mp.mode, dateDigits);
      if (logWbBadge) {
        const wi = check.workedInfo;
        if (wi) {
          logWbBadge.style.display = 'inline-flex';
          logWbBadge.className = 'tm-wb-badge is-worked';
          logWbBadge.textContent = '✓';
          logWbBadge.title = `Worked ${wi.count}x`;
        } else {
          logWbBadge.style.display = 'inline-flex';
          logWbBadge.className = 'tm-wb-badge is-new';
          logWbBadge.textContent = 'NEW';
          logWbBadge.title = 'Not in synced logbook';
        }
      }
      if (check.isSameDayDupe) {
        const srcTxt = check.sameDaySource === 'pending' ? 'pending queue'
          : check.sameDaySource === 'session' ? 'this session'
          : 'QRZ Logbook';
        logDupeBanner.textContent = `Heads up: ${logTargetPinned.call} was already logged on ${dateDigits} (${srcTxt}). You can still confirm to log again.`;
        logDupeBanner.className = 'tm-log-banner is-warn';
        logDupeBanner.style.display = 'block';
      } else if (check.workedInfo) {
        const wi = check.workedInfo;
        const bm = [wi.lastBand, wi.lastSubmode || wi.lastMode].filter(Boolean).join(' ');
        const parts = [`Worked before: ${wi.count}×`];
        if (wi.lastDate) parts.push(`Last ${wi.lastDate}`);
        if (bm) parts.push(bm);
        logDupeBanner.textContent = parts.join(' • ');
        logDupeBanner.className = 'tm-log-banner is-info';
        logDupeBanner.style.display = 'block';
      } else {
        logDupeBanner.style.display = 'none';
      }
    };

    const closeLogModal = () => {
      if (logAutoCloseTimer) { clearTimeout(logAutoCloseTimer); logAutoCloseTimer = null; }
      if (logBackdrop) logBackdrop.classList.remove('open');
      logTargetPinned = null;
    };

    let myLocalWxCache = null;
    const fmtWxShort = (wx) => {
      if (!wx || wx.tempC === undefined || wx.tempC === null || !Number.isFinite(Number(wx.tempC))) return '';
      const desc = String(wx.desc || '').trim();
      return `${Math.round(Number(wx.tempC))}°C${desc ? ' ' + desc : ''}`;
    };
    const appendLogWxAndCredit = (baseText, myWx, theirWx) => {
      const CREDIT = 'Logged using https://talkmap.net/';
      const raw = String(baseText || '').trim();
      let out = raw;
      const myStr = fmtWxShort(myWx);
      const theirStr = fmtWxShort(theirWx);
      const wxBits = [];
      if (myStr && !/\bMy WX:/i.test(out)) wxBits.push(`My WX: ${myStr}`);
      if (theirStr && !/\bTheir WX:/i.test(out)) wxBits.push(`Their WX: ${theirStr}`);
      if (wxBits.length) {
        const creditIdx = out.toLowerCase().indexOf('logged using https://talkmap.net');
        if (creditIdx >= 0) {
          const before = out.slice(0, creditIdx).replace(/[\s·|]+$/, '');
          const after = out.slice(creditIdx).trim();
          out = [before, wxBits.join(' · '), after].filter(Boolean).join(' | ');
        } else {
          out = [out, wxBits.join(' · ')].filter(Boolean).join(' | ');
        }
      }
      if (!out.toLowerCase().includes('talkmap.net')) {
        out = [out, CREDIT].filter(Boolean).join(' | ');
      }
      return out.slice(0, 300);
    };

    const openLogModal = () => {
      const s = api.getState();
      if (!s.logbook || !s.logbook.verified) return;
      if (!s.pinned || !s.pinned.call) {
        showToast('Pin a station first to log a QSO.', 'warn');
        return;
      }
      if (!logBackdrop) return;
      if (logAutoCloseTimer) { clearTimeout(logAutoCloseTimer); logAutoCloseTimer = null; }
      const p = s.pinned;
      logTargetPinned = { ...p };
      const callStr = String(p.call || '').trim().toUpperCase();
      if (logCall) logCall.textContent = callStr;
      if (logFlag) {
        if (p.iso) {
          logFlag.src = `https://flagcdn.com/w80/${p.iso}.png`;
          logFlag.style.display = 'block';
        } else {
          logFlag.style.display = 'none';
        }
      }
      if (logName) logName.textContent = p.name || '—';
      const qthParts = [p.location || '', p.grid || ''].filter(Boolean);
      if (logQth) logQth.textContent = qthParts.join(' · ') || '—';
      const utc = fmtUtcParts(Date.now());
      if (logDate) logDate.value = utc.date;
      if (logTime) logTime.value = utc.time;
      if (logBand) logBand.value = s.logbook.band !== undefined ? s.logbook.band : '70cm';
      const sug = typeof api.getSuggestedLogMode === 'function'
        ? api.getSuggestedLogMode(p.tgNum || s.primaryTg)
        : { mode: 'DIGITALVOICE', submode: 'DMR' };
      const sugVal = sug.submode ? `${sug.mode}:${sug.submode}` : sug.mode;
      if (logMode) {
        const hasOpt = Array.from(logMode.options).some(o => o.value === sugVal);
        logMode.value = hasOpt ? sugVal : 'DIGITALVOICE:DMR';
      }
      if (logFreq) logFreq.value = s.logbook.freq || '';
      if (logPwr) logPwr.value = s.logbook.txPwr || '';
      logRstRcvd = setRstVuMeter(logRstRcvdMeter, logRstRcvdVal, s.logbook.rstRcvd || '59');
      logRstSent = setRstVuMeter(logRstSentMeter, logRstSentVal, s.logbook.rstSent || '59');
      if (logComment) {
        const tgLbl = p.tgNum ? formatHeroTgLabel(s, p.tgNum) : '';
        const modeLbl = sug.submode || sug.mode || 'DMR';
        const cmtPrefix = String(s.logbook.commentPrefix || '').trim();
        const baseCmt = [cmtPrefix, 'TalkMap', modeLbl, tgLbl].filter(Boolean).join(' ');
        logComment.value = appendLogWxAndCredit(baseCmt, myLocalWxCache, p.weather || null);
      }
      const svcMod = window.__tmServicesV2;
      if (svcMod && typeof svcMod.resolveWeather === 'function' && s.homeCoord && Number.isFinite(s.homeCoord.lat)) {
        svcMod.resolveWeather(s.homeCoord.lat, s.homeCoord.lon, (wx) => {
          if (!wx) return;
          myLocalWxCache = wx;
          if (logBackdrop && logBackdrop.classList.contains('open') && logComment && logTargetPinned && logTargetPinned.call === p.call) {
            logComment.value = appendLogWxAndCredit(logComment.value, myLocalWxCache, logTargetPinned.weather || null);
          }
        });
      }
      if (logStatus) {
        logStatus.textContent = '';
        logStatus.className = 'tm-log-status';
      }
      if (logConfirmBtn) {
        logConfirmBtn.disabled = false;
        logConfirmBtn.textContent = 'Confirm & Log';
      }
      if (logOpenExportBtn) {
        const total = (Number(s.logbook.sessionCount) || 0) + (Number(s.logbook.pendingCount) || 0);
        logOpenExportBtn.style.display = total > 0 ? 'inline-flex' : 'none';
      }
      updateLogDupeBanner();
      logBackdrop.classList.add('open');
      if (logConfirmBtn) logConfirmBtn.focus();
    };

    const onLogNowClick = () => {
      const utc = fmtUtcParts(Date.now());
      if (logDate) logDate.value = utc.date;
      if (logTime) logTime.value = utc.time;
      updateLogDupeBanner();
    };

    const onLogRstRcvdClick = (e) => {
      const bar = e.target.closest('.tm-vu-bar');
      if (!bar) return;
      logRstRcvd = setRstVuMeter(logRstRcvdMeter, logRstRcvdVal, bar.getAttribute('data-rst'));
    };

    const onLogRstSentClick = (e) => {
      const bar = e.target.closest('.tm-vu-bar');
      if (!bar) return;
      logRstSent = setRstVuMeter(logRstSentMeter, logRstSentVal, bar.getAttribute('data-rst'));
    };

    const onLogConfirmClick = async () => {
      if (!logTargetPinned || typeof api.logQso !== 'function') return;
      const p = logTargetPinned;
      const mp = parseModePair(logMode ? logMode.value : 'DIGITALVOICE:DMR');
      const payload = {
        call: String(p.call || '').trim().toUpperCase(),
        qso_date: logDate ? logDate.value.replace(/\D/g, '').slice(0, 8) : '',
        time_on: logTime ? logTime.value.replace(/\D/g, '').slice(0, 4) : '',
        band: logBand ? logBand.value : '',
        mode: mp.mode,
        submode: mp.submode,
        freq: logFreq ? logFreq.value.replace(/[^0-9.]/g, '') : '',
        tx_pwr: logPwr ? logPwr.value.replace(/[^0-9.]/g, '') : '',
        rst_sent: logRstSent || '59',
        rst_rcvd: logRstRcvd || '59',
        name: p.name || '',
        gridsquare: p.grid || '',
        qth: p.location || '',
        country: p.country || '',
        comment: appendLogWxAndCredit(logComment ? logComment.value.trim() : '', myLocalWxCache, p.weather || null)
      };
      if (logConfirmBtn) {
        logConfirmBtn.disabled = true;
        logConfirmBtn.textContent = 'Logging…';
      }
      if (logStatus) {
        logStatus.textContent = 'Sending QSO to QRZ Logbook…';
        logStatus.className = 'tm-log-status';
      }
      const res = await api.logQso(payload);
      if (res && res.ok) {
        if (logStatus) {
          logStatus.textContent = `Logged ${payload.call} to QRZ Logbook ✓`;
          logStatus.className = 'tm-log-status is-ok';
        }
        if (logConfirmBtn) logConfirmBtn.textContent = 'Logged ✓';
        showToast(`Logged ${payload.call} to QRZ ✓`, 'ok');
        logAutoCloseTimer = setTimeout(() => {
          closeLogModal();
        }, 850);
      } else if (res && res.queued) {
        if (logStatus) {
          logStatus.textContent = `Saved locally (pending retry): ${res.error || 'Relay unavailable'}`;
          logStatus.className = 'tm-log-status is-warn';
        }
        if (logConfirmBtn) {
          logConfirmBtn.disabled = false;
          logConfirmBtn.textContent = 'Confirm & Log';
        }
        showToast(`Queued ${payload.call} for retry`, 'warn');
      } else {
        if (logStatus) {
          logStatus.textContent = (res && res.error) ? res.error : 'Failed to log QSO.';
          logStatus.className = 'tm-log-status is-err';
        }
        if (logConfirmBtn) {
          logConfirmBtn.disabled = false;
          logConfirmBtn.textContent = 'Confirm & Log';
        }
      }
      syncLogbookCfgUi(api.getState());
    };

    const syncExportCounts = () => {
      const s = api.getState();
      const sCnt = Number(s.logbook && s.logbook.sessionCount) || 0;
      const pCnt = Number(s.logbook && s.logbook.pendingCount) || 0;
      if (expScopeAllLbl) expScopeAllLbl.textContent = `All local entries (${sCnt + pCnt})`;
      if (expScopeSessLbl) expScopeSessLbl.textContent = `Confirmed to QRZ only (${sCnt})`;
      if (expScopePendLbl) expScopePendLbl.textContent = `Pending retry only (${pCnt})`;
    };

    const openExpModal = () => {
      const s = api.getState();
      if (!s.logbook || !s.logbook.verified || !expBackdrop) return;
      syncExportCounts();
      if (expClearChk) expClearChk.checked = false;
      if (expClearBtn) expClearBtn.disabled = true;
      expBackdrop.classList.add('open');
    };

    const closeExpModal = () => {
      if (expBackdrop) expBackdrop.classList.remove('open');
    };

    const sanitizeSlug = (str, fallback) => {
      const cleaned = String(str || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      return cleaned || fallback;
    };

    const csvCell = (val) => {
      let s = String(val ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };

    const adifTag = (name, val) => {
      const clean = String(val ?? '').replace(/[<>]/g, '').replace(/[\r\n]+/g, ' ').trim();
      if (!clean) return '';
      return `<${name}:${clean.length}>${clean} `;
    };

    const downloadBlobFile = (filename, content, mime) => {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    };

    const onExpDownloadClick = () => {
      if (typeof api.getLogExportRecords !== 'function') return;
      const s = api.getState();
      const fmtInput = root.querySelector('input[name="tmExpFmt"]:checked');
      const scopeInput = root.querySelector('input[name="tmExpScope"]:checked');
      const fmt = fmtInput ? fmtInput.value : 'adi';
      const scope = scopeInput ? scopeInput.value : 'all';
      const records = api.getLogExportRecords(scope);
      if (!records.length) {
        showToast('No records to export in that selection.', 'warn');
        return;
      }
      const callSlug = sanitizeSlug(s.myCallsign || (s.logbook && s.logbook.callsign), 'station');
      const dateTag = fmtUtcParts(Date.now()).date;
      const baseName = `talkmap_${callSlug}_${dateTag}`;
      const stationCall = String(s.myCallsign || (s.logbook && s.logbook.callsign) || '').trim().toUpperCase();
      const myGrid = String(s.homeGrid || '').trim().toUpperCase();

      if (fmt === 'csv') {
        const header = 'Status,QSO_Date_UTC,Time_UTC,Callsign,Name,Band,Mode,Submode,Freq_MHz,TX_Pwr_W,RST_Sent,RST_Rcvd,Grid,QTH,Country,Comments\n';
        const rows = records.map(rec => [
          rec.status || 'confirmed',
          rec.qso_date || '',
          rec.time_on || '',
          rec.call || '',
          rec.name || '',
          rec.band || '',
          rec.mode || '',
          rec.submode || '',
          rec.freq || '',
          rec.tx_pwr || '',
          rec.rst_sent || '59',
          rec.rst_rcvd || '59',
          rec.gridsquare || '',
          rec.qth || '',
          rec.country || '',
          rec.comment || ''
        ].map(csvCell).join(',')).join('\n');
        downloadBlobFile(`${baseName}.csv`, header + rows, 'text/csv;charset=utf-8');
        showToast(`Exported ${records.length} QSOs (.csv)`, 'ok');
      } else {
        let out = `TalkMap ADIF Export\n<ADIF_VER:5>3.1.4\n<PROGRAMID:7>TalkMap\n<EOH>\n`;
        records.forEach(rec => {
          out += adifTag('CALL', rec.call)
            + adifTag('QSO_DATE', rec.qso_date)
            + adifTag('TIME_ON', rec.time_on)
            + adifTag('BAND', rec.band)
            + adifTag('MODE', rec.mode)
            + adifTag('SUBMODE', rec.submode)
            + adifTag('FREQ', rec.freq)
            + adifTag('TX_PWR', rec.tx_pwr)
            + adifTag('RST_SENT', rec.rst_sent || '59')
            + adifTag('RST_RCVD', rec.rst_rcvd || '59')
            + adifTag('STATION_CALLSIGN', rec.station_callsign || stationCall)
            + adifTag('OPERATOR', rec.station_callsign || stationCall)
            + adifTag('MY_GRIDSQUARE', rec.my_gridsquare || myGrid)
            + adifTag('NAME', rec.name)
            + adifTag('GRIDSQUARE', rec.gridsquare)
            + adifTag('QTH', rec.qth)
            + adifTag('COUNTRY', rec.country)
            + adifTag('COMMENT', rec.comment)
            + '<EOR>\n';
        });
        downloadBlobFile(`${baseName}.adi`, out, 'text/plain;charset=utf-8');
        showToast(`Exported ${records.length} QSOs (.adi)`, 'ok');
      }
      closeExpModal();
    };

    const onExpClearChkChange = () => {
      if (expClearBtn && expClearChk) expClearBtn.disabled = !expClearChk.checked;
    };

    const onExpClearClick = () => {
      if (!expClearChk || !expClearChk.checked) return;
      if (typeof api.clearSessionLogs === 'function') api.clearSessionLogs(true);
      expClearChk.checked = false;
      if (expClearBtn) expClearBtn.disabled = true;
      syncExportCounts();
      syncLogbookCfgUi(api.getState());
      showToast('Local export log cleared.', 'ok');
      closeExpModal();
    };

    const onLbRetryClick = async () => {
      if (typeof api.retryPendingLogs !== 'function') return;
      const res = await api.retryPendingLogs();
      if (res && res.sent > 0 && res.remaining === 0) {
        showToast(`Uploaded ${res.sent} pending QSO${res.sent === 1 ? '' : 's'} to QRZ ✓`, 'ok');
      } else if (res && res.remaining > 0) {
        showToast(`Sent ${res.sent}, ${res.remaining} still pending`, 'warn');
      }
      syncLogbookCfgUi(api.getState());
    };

    const onLogBackdropClick = (e) => { if (e.target === logBackdrop) closeLogModal(); };
    const onExpBackdropClick = (e) => { if (e.target === expBackdrop) closeExpModal(); };
    const onWorkLogClick = (e) => {
      e.stopPropagation();
      openLogModal();
    };

    const onLbSyncClick = () => {
      if (typeof api.syncLogbook === 'function') api.syncLogbook({ forceFull: false });
    };

    const onLbFullSyncClick = () => {
      if (typeof api.syncLogbook === 'function') api.syncLogbook({ forceFull: true });
    };

    const onLbEyeClick = () => {
      if (!cfgLbKey || !cfgLbEyeBtn) return;
      const show = cfgLbKey.type === 'password';
      cfgLbKey.type = show ? 'text' : 'password';
      cfgLbEyeBtn.textContent = show ? 'Hide' : 'Show';
    };

    const onLbTestClick = async () => {
      if (typeof api.testLogbookKey !== 'function') return;
      const typed = cfgLbKey ? cfgLbKey.value.trim() : '';
      const rem = cfgLbRemember ? Boolean(cfgLbRemember.checked) : false;
      const res = await api.testLogbookKey(typed || undefined, rem);
      if (res && res.ok && cfgLbKey) {
        cfgLbKey.value = '';
        cfgLbKey.type = 'password';
        if (cfgLbEyeBtn) cfgLbEyeBtn.textContent = 'Show';
        const masked = typeof api.getLogbookKeyMasked === 'function' ? api.getLogbookKeyMasked() : '';
        cfgLbKey.placeholder = masked || 'Connected (hidden)';
      }
      syncLogbookCfgUi(api.getState());
    };

    const onLbRememberChange = () => {
      if (typeof api.setLogbookRemember === 'function' && cfgLbRemember) {
        api.setLogbookRemember(cfgLbRemember.checked);
      }
    };

    const onLbDisconnectClick = () => {
      if (typeof api.disconnectLogbook === 'function') api.disconnectLogbook();
      if (cfgLbKey) {
        cfgLbKey.value = '';
        cfgLbKey.placeholder = 'XXXX-XXXX-XXXX-XXXX';
      }
      if (cfgLbRemember) cfgLbRemember.checked = false;
      syncLogbookCfgUi(api.getState());
    };

    const onLbKeyKeyDown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onLbTestClick();
      }
    };

    const openCfg = () => {
      if (!cfgBackdrop) return;
      closeQuickMenu();
      const s = api.getState();
      if (cfgCallsign) cfgCallsign.value = s.myCallsign || '';
      if (cfgGrid) cfgGrid.value = s.homeGrid || '';
      if (cfgLayout) {
        const layouts = (Array.isArray(s.layouts) && s.layouts.length)
          ? s.layouts
          : ['world-map-v2'];
        cfgLayout.innerHTML = layouts
          .map(name => `<option value="${name}">${name}</option>`)
          .join('');
        cfgLayout.value = s.layout || layouts[0];
      }
      pendingPhotoFrame = s.photoFrame === 'circle' ? 'circle' : 'rounded';
      syncPhotoFrameSeg();
      if (s.logbook) {
        if (cfgLbKey) {
          cfgLbKey.value = '';
          const masked = typeof api.getLogbookKeyMasked === 'function' ? api.getLogbookKeyMasked() : '';
          cfgLbKey.placeholder = s.logbook.hasKey && masked ? `${masked} (enter to replace)` : 'XXXX-XXXX-XXXX-XXXX';
        }
        if (cfgLbRemember) cfgLbRemember.checked = Boolean(s.logbook.remember);
        if (cfgLbBand) cfgLbBand.value = s.logbook.band !== undefined ? s.logbook.band : '70cm';
        if (cfgLbMode) cfgLbMode.value = s.logbook.modeOverride || 'auto';
        if (cfgLbFreq) cfgLbFreq.value = s.logbook.freq || '';
        if (cfgLbPwr) cfgLbPwr.value = s.logbook.txPwr || '';
        if (cfgLbRstSent) cfgLbRstSent.value = s.logbook.rstSent || '59';
        if (cfgLbRstRcvd) cfgLbRstRcvd.value = s.logbook.rstRcvd || '59';
        if (cfgLbCommentPrefix) cfgLbCommentPrefix.value = s.logbook.commentPrefix || '';
      }
      syncLogbookCfgUi(s);
      setGeoStatus('');
      cfgBackdrop.classList.add('open');
      if (cfgCallsign) cfgCallsign.focus();
    };
    const closeCfg = () => cfgBackdrop && cfgBackdrop.classList.remove('open');
    const saveCfg = () => {
      const s = api.getState();
      if (cfgCallsign && typeof api.setMyCallsign === 'function') {
        api.setMyCallsign(cfgCallsign.value);
      }
      if (cfgGrid) {
        const ok = api.setHomeGrid(cfgGrid.value);
        if (!ok) {
          setGeoStatus('Invalid grid. Use 4 or 6 chars (e.g. LL75 or LL75NB).', true);
          cfgGrid.focus();
          return;
        }
      }
      if (typeof api.setPhotoFrame === 'function') {
        api.setPhotoFrame(pendingPhotoFrame);
      }
      if (s.logbook && s.logbook.verified && typeof api.updateLogbookConfig === 'function') {
        api.updateLogbookConfig({
          band: cfgLbBand ? cfgLbBand.value : s.logbook.band,
          modeOverride: cfgLbMode ? cfgLbMode.value : s.logbook.modeOverride,
          freq: cfgLbFreq ? cfgLbFreq.value : s.logbook.freq,
          txPwr: cfgLbPwr ? cfgLbPwr.value : s.logbook.txPwr,
          rstSent: cfgLbRstSent ? cfgLbRstSent.value : s.logbook.rstSent,
          rstRcvd: cfgLbRstRcvd ? cfgLbRstRcvd.value : s.logbook.rstRcvd,
          commentPrefix: cfgLbCommentPrefix ? cfgLbCommentPrefix.value : s.logbook.commentPrefix
        });
      }
      if (cfgLayout && cfgLayout.value !== s.layout && typeof api.setLayout === 'function') {
        api.setLayout(cfgLayout.value);
      }
      closeCfg();
    };
    const onBackdropClick = (e) => { if (e.target === cfgBackdrop) closeCfg(); };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (expBackdrop && expBackdrop.classList.contains('open')) closeExpModal();
        else if (logBackdrop && logBackdrop.classList.contains('open')) closeLogModal();
        else if (cfgBackdrop && cfgBackdrop.classList.contains('open')) closeCfg();
        else if (qdOpen) closeQuickMenu();
        else if (openPicker && tgPopover) {
          openPicker = null;
          editingSlot = null;
          tgPopover.classList.remove('open');
        } else if (hoseOpen) {
          closeHoseDrawer();
        }
      }
    };
    let syncWorkingHeightFn = null;
    const onResize = () => {
      if (qdOpen) syncQdTop();
      if (openPicker) {
        positionPopover(getVisibleAnchor(openPicker));
      }
      if (typeof syncWorkingHeightFn === 'function') syncWorkingHeightFn();
    };

    if (primaryBadge) primaryBadge.addEventListener('click', onPrimaryBadgeClick);
    if (tabPrimaryBadge) tabPrimaryBadge.addEventListener('click', onPrimaryBadgeClick);
    if (secondaryBadge) secondaryBadge.addEventListener('click', onSecondaryBadgeClick);
    if (tabSecondaryBadge) tabSecondaryBadge.addEventListener('click', onSecondaryBadgeClick);
    if (secondaryAddBtn) secondaryAddBtn.addEventListener('click', onSecondaryBadgeClick);
    if (tgAddBtn) tgAddBtn.addEventListener('click', onAddTgSubmit);
    if (tgNumInput) tgNumInput.addEventListener('keydown', onTgPopInputKeyDown);
    if (tgLabelInput) tgLabelInput.addEventListener('keydown', onTgPopInputKeyDown);
    if (tgPopClose) tgPopClose.addEventListener('click', onTgPopClose);
    if (tgPopGrid) {
      tgPopGrid.addEventListener('click', onTgPopGridClick);
      tgPopGrid.addEventListener('keydown', onTgPopGridKeyDown);
    }
    if (listenBtn) listenBtn.addEventListener('click', onListen);
    if (hoseClose) hoseClose.addEventListener('click', closeHoseDrawer);
    if (hosePopout) hosePopout.addEventListener('click', onHosePopout);
    if (alertTopBtn) alertTopBtn.addEventListener('click', onAlertTopClick);
    if (quickMenuBtn) quickMenuBtn.addEventListener('click', onQuickMenuToggle);
    if (qdBackdrop) qdBackdrop.addEventListener('click', onQdBackdropClick);
    if (qdInfoBtn) qdInfoBtn.addEventListener('click', onQdInfoClick);
    if (qdBackBtn) qdBackBtn.addEventListener('click', onQdBackClick);
    if (qdThemeGrid) qdThemeGrid.addEventListener('click', onQdThemeGridClick);
    if (cfgBtn) cfgBtn.addEventListener('click', openCfg);
    if (cfgCloseBtn) cfgCloseBtn.addEventListener('click', closeCfg);
    if (cfgCancelBtn) cfgCancelBtn.addEventListener('click', closeCfg);
    if (cfgSaveBtn) cfgSaveBtn.addEventListener('click', saveCfg);
    if (cfgDetectBtn) cfgDetectBtn.addEventListener('click', onDetectGrid);
    if (cfgPhotoFrameGroup) cfgPhotoFrameGroup.addEventListener('click', onPhotoFrameSegClick);
    if (cfgLbEyeBtn) cfgLbEyeBtn.addEventListener('click', onLbEyeClick);
    if (cfgLbTestBtn) cfgLbTestBtn.addEventListener('click', onLbTestClick);
    if (cfgLbSyncBtn) cfgLbSyncBtn.addEventListener('click', onLbSyncClick);
    if (cfgLbFullSyncBtn) cfgLbFullSyncBtn.addEventListener('click', onLbFullSyncClick);
    if (cfgLbRetryBtn) cfgLbRetryBtn.addEventListener('click', onLbRetryClick);
    if (cfgLbExportBtn) cfgLbExportBtn.addEventListener('click', openExpModal);
    if (cfgLbRemember) cfgLbRemember.addEventListener('change', onLbRememberChange);
    if (cfgLbDisconnectBtn) cfgLbDisconnectBtn.addEventListener('click', onLbDisconnectClick);
    if (cfgLbKey) cfgLbKey.addEventListener('keydown', onLbKeyKeyDown);
    if (cfgBackdrop) cfgBackdrop.addEventListener('click', onBackdropClick);
    if (wLogBtn) wLogBtn.addEventListener('click', onWorkLogClick);
    if (logCloseBtn) logCloseBtn.addEventListener('click', closeLogModal);
    if (logCancelBtn) logCancelBtn.addEventListener('click', closeLogModal);
    if (logConfirmBtn) logConfirmBtn.addEventListener('click', onLogConfirmClick);
    if (logOpenExportBtn) logOpenExportBtn.addEventListener('click', openExpModal);
    if (logNowBtn) logNowBtn.addEventListener('click', onLogNowClick);
    if (logDate) logDate.addEventListener('input', updateLogDupeBanner);
    if (logBand) logBand.addEventListener('change', updateLogDupeBanner);
    if (logMode) logMode.addEventListener('change', updateLogDupeBanner);
    if (logRstRcvdMeter) logRstRcvdMeter.addEventListener('click', onLogRstRcvdClick);
    if (logRstSentMeter) logRstSentMeter.addEventListener('click', onLogRstSentClick);
    if (logBackdrop) logBackdrop.addEventListener('click', onLogBackdropClick);
    if (expCloseBtn) expCloseBtn.addEventListener('click', closeExpModal);
    if (expCancelBtn) expCancelBtn.addEventListener('click', closeExpModal);
    if (expDownloadBtn) expDownloadBtn.addEventListener('click', onExpDownloadClick);
    if (expClearChk) expClearChk.addEventListener('change', onExpClearChkChange);
    if (expClearBtn) expClearBtn.addEventListener('click', onExpClearClick);
    if (expBackdrop) expBackdrop.addEventListener('click', onExpBackdropClick);
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);

    function renderControls(s) {
      const dot = r('connDot');
      if (dot) {
        dot.className = 'tm-conn-dot ' + (s.connState === 'live' ? 'live' : (s.connState === 'err' || s.connState === 'offline') ? 'err' : '');
      }
      syncLogbookCfgUi(s);

      if (myCallsignBadge) {
        myCallsignBadge.style.display = 'none';
      }

      if (qdThemeGrid) {
        const rawList = Array.isArray(s.themes) && s.themes.length ? s.themes : ['dark'];
        const list = rawList.map(t => String(t).trim().toLowerCase()).filter(Boolean);
        const targetTheme = String(s.theme || 'dark').trim().toLowerCase();
        const sig = list.join('|');
        if (qdThemeGrid.dataset.optsSig !== sig) {
          qdThemeGrid.innerHTML = list.map((t) => {
            const sw = THEME_SWATCHES[t] || {
              label: t.charAt(0).toUpperCase() + t.slice(1),
              bg: '#1b1c1f',
              accent: '#7dd3fc',
              text: '#f4f4f5',
              border: 'rgba(212,212,216,0.28)',
            };
            const isAct = t === targetTheme;
            return `<button type="button" class="tm-qd-theme-btn${isAct ? ' is-active' : ''}" data-theme-val="${escHtml(t)}" aria-pressed="${isAct ? 'true' : 'false'}" style="--sw-bg:${sw.bg};--sw-accent:${sw.accent};--sw-text:${sw.text};--sw-border:${sw.border};"><span class="tm-qd-swatch-dot" aria-hidden="true"></span><span>${escHtml(sw.label)}</span></button>`;
          }).join('');
          qdThemeGrid.dataset.optsSig = sig;
        } else {
          qdThemeGrid.querySelectorAll('[data-theme-val]').forEach((el) => {
            const isAct = el.getAttribute('data-theme-val') === targetTheme;
            el.classList.toggle('is-active', isAct);
            el.setAttribute('aria-pressed', isAct ? 'true' : 'false');
          });
        }
      }

      const primaryTxt = formatPrimaryPillLabel(s.primaryTg);
      if (primaryBadge && primaryBadge.textContent !== primaryTxt) {
        primaryBadge.textContent = primaryTxt;
      }
      if (tabPrimaryBadge && tabPrimaryBadge.textContent !== primaryTxt) {
        tabPrimaryBadge.textContent = primaryTxt;
      }
      if (listenBtn) {
        const canHose = isNumericTg(s.primaryTg);
        listenBtn.style.opacity = canHose ? '' : '0.45';
        listenBtn.title = canHose
          ? 'Toggle inline Hoseline audio'
          : 'Hoseline audio is only available for BrandMeister DMR TGs';
      }
      if (hoseOpen || !isNumericTg(s.primaryTg)) {
        syncHoseDrawer(s.primaryTg);
      }

      const secCount = (s.secondaryTgs || []).length;
      const secTxt = secCount > 0 ? `TG(s) (${secCount})` : 'TG(s)';
      if (secondaryBadge) {
        if (secondaryBadge.textContent !== secTxt) secondaryBadge.textContent = secTxt;
        secondaryBadge.classList.toggle('has-active', secCount > 0);
      }
      if (tabSecondaryBadge) {
        if (tabSecondaryBadge.textContent !== secTxt) tabSecondaryBadge.textContent = secTxt;
        tabSecondaryBadge.classList.toggle('has-active', secCount > 0);
      }

      syncTopAlertBadge();

      if (openPicker && !editingSlot) {
        renderPopoverGrid(s);
      }
    }

    const pListEl = r('primaryList');
    const sListEl = r('secondaryList');
    const heroCardEl = root.querySelector('.tm-talker-card');
    const heroNameEl = r('name');
    const workingCardEl = r('workingCard');
    const wCloseFab = r('wCloseFab');
    const wwPhotoEl = r('wwPhoto');
    const wwPhotoFallbackEl = r('wwPhotoFallback');
    let pListSig = '';
    let sListSig = '';
    let wxSig = '';
    let wWxSig = '';
    let lastFlagSrc = '';
    let lastWFlagSrc = '';
    let lastWwPhotoSrc = '';
    let lastTabSecSig = '';

    const syncWorkingHeight = () => {
      if (!workingCardEl || !heroCardEl || workingCardEl.style.display === 'none') return;
      if (workingCardEl.style.height) workingCardEl.style.height = '';
      if (window.innerWidth <= window.innerHeight) {
        if (workingCardEl.style.width) workingCardEl.style.width = '';
        return;
      }
      const rect = heroCardEl.getBoundingClientRect();
      const w = Math.round(rect.width);
      if (w > 0) {
        const nextW = `${w}px`;
        if (workingCardEl.style.width !== nextW) workingCardEl.style.width = nextW;
      }
    };
    syncWorkingHeightFn = syncWorkingHeight;

    let heroRo = null;
    if (typeof ResizeObserver === 'function' && heroCardEl) {
      heroRo = new ResizeObserver(syncWorkingHeight);
      heroRo.observe(heroCardEl);
    }

    const onWwPhotoError = () => {
      if (wwPhotoEl) wwPhotoEl.style.display = 'none';
      if (wwPhotoFallbackEl) wwPhotoFallbackEl.style.display = 'block';
    };
    if (wwPhotoEl) wwPhotoEl.addEventListener('error', onWwPhotoError);

    const DOUBLE_TAP_MS = 380;
    const OPEN_GUARD_MS = 500;
    let lastTapInfo = { key: '', ts: 0 };
    let lastQrzOpenInfo = { call: '', ts: 0 };

    const openQrzNewTab = (rawCall) => {
      const cs = String(rawCall || '').trim().toUpperCase();
      if (!cs) return;
      const now = Date.now();
      if (lastQrzOpenInfo.call === cs && (now - lastQrzOpenInfo.ts) < OPEN_GUARD_MS) return;
      lastQrzOpenInfo = { call: cs, ts: now };
      try {
        const sel = window.getSelection && window.getSelection();
        if (sel && typeof sel.removeAllRanges === 'function') sel.removeAllRanges();
      } catch {}
      const a = document.createElement('a');
      a.href = qrzUrl(cs);
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.display = 'none';
      document.body.appendChild(a);
      try { a.click(); } catch {}
      document.body.removeChild(a);
    };

    const handleStationTap = (tapKey, stationObj, rawCall) => {
      if (!stationObj || !rawCall) return;
      const now = Date.now();
      const isDouble = lastTapInfo.key === tapKey && (now - lastTapInfo.ts) <= DOUBLE_TAP_MS;
      if (typeof api.pinStation === 'function') api.pinStation(stationObj);
      if (isDouble) {
        lastTapInfo = { key: '', ts: 0 };
        openQrzNewTab(rawCall);
      } else {
        lastTapInfo = { key: tapKey, ts: now };
      }
    };

    const onHeroCardClick = (e) => {
      if (!state || !state.active || !state.active.cs) return;
      if (e.target && e.target.closest && e.target.closest('.tm-copy-dmr')) return;
      const cs = String(state.active.cs).trim().toUpperCase();
      handleStationTap(`hero:${cs}`, state.active, cs);
    };
    const onHeroCardDblClick = (e) => {
      if (!state || !state.active || !state.active.cs) return;
      if (e.target && e.target.closest && e.target.closest('.tm-copy-dmr')) return;
      openQrzNewTab(state.active.cs);
    };
    const onHeroCardKeyDown = (e) => {
      if (e.target && e.target.closest && e.target.closest('.tm-copy-dmr')) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (state && state.active && typeof api.pinStation === 'function') {
          api.pinStation(state.active);
        }
      }
    };
    const onWorkClose = (e) => {
      e.stopPropagation();
      if (typeof api.unpinStation === 'function') api.unpinStation();
    };

    const copyTextFallback = (text) => {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(text).catch(() => {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand('copy'); } catch {}
          document.body.removeChild(ta);
        });
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
      return Promise.resolve();
    };

    const heroDmrIdEl = r('dmrId');
    const heroDmrTextEl = r('dmrIdText');
    const workDmrIdEl = r('wDmrId');
    let heroCopyTimer = null;
    let workCopyTimer = null;

    const triggerCopyDmr = (rawId, wrapEl, textEl, isHero) => {
      const numId = String(rawId || '').replace(/\D+/g, '');
      if (!numId || !wrapEl) return;
      copyTextFallback(numId);
      wrapEl.classList.add('is-copied');
      if (isHero) {
        if (heroCopyTimer) clearTimeout(heroCopyTimer);
        if (textEl) textEl.textContent = `Copied ${numId}`;
        heroCopyTimer = setTimeout(() => {
          heroCopyTimer = null;
          wrapEl.classList.remove('is-copied');
          const curId = state && state.active && state.active.id && state.active.id !== '0' ? state.active.id : '';
          if (textEl && curId) textEl.textContent = `DMR ID: ${curId}`;
        }, 1200);
      } else {
        if (workCopyTimer) clearTimeout(workCopyTimer);
        const orig = wrapEl.dataset.origLine || wrapEl.textContent;
        wrapEl.textContent = `Copied ${numId}`;
        workCopyTimer = setTimeout(() => {
          workCopyTimer = null;
          wrapEl.classList.remove('is-copied');
          if (wrapEl.dataset.origLine || orig) wrapEl.textContent = wrapEl.dataset.origLine || orig;
        }, 1200);
      }
    };

    const onHeroDmrClick = (e) => {
      const id = state && state.active && state.active.id && state.active.id !== '0' ? state.active.id : '';
      if (!id) return;
      e.stopPropagation();
      triggerCopyDmr(id, heroDmrIdEl, heroDmrTextEl, true);
    };
    const onHeroDmrKeyDown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onHeroDmrClick(e);
      }
    };
    const onWorkDmrClick = (e) => {
      const id = state && state.pinned && state.pinned.id && state.pinned.id !== '0' ? state.pinned.id : '';
      if (!id) return;
      e.stopPropagation();
      triggerCopyDmr(id, workDmrIdEl, null, false);
    };
    const onWorkDmrKeyDown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onWorkDmrClick(e);
      }
    };

    if (heroCardEl) {
      heroCardEl.addEventListener('click', onHeroCardClick);
      heroCardEl.addEventListener('dblclick', onHeroCardDblClick);
      heroCardEl.addEventListener('keydown', onHeroCardKeyDown);
    }
    if (heroDmrIdEl) {
      heroDmrIdEl.addEventListener('click', onHeroDmrClick);
      heroDmrIdEl.addEventListener('keydown', onHeroDmrKeyDown);
    }
    if (workDmrIdEl) {
      workDmrIdEl.addEventListener('click', onWorkDmrClick);
      workDmrIdEl.addEventListener('keydown', onWorkDmrKeyDown);
    }
    if (wCloseFab) wCloseFab.addEventListener('click', onWorkClose);

    const onPrimaryListClick = (e) => {
      const rowEl = e.target && e.target.closest ? e.target.closest('.tm-p-row') : null;
      if (!rowEl || !pListEl || !pListEl.contains(rowEl)) return;
      const linkEl = e.target && e.target.closest ? e.target.closest('a.tm-call-link') : null;
      if (linkEl) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
        e.preventDefault();
      }
      const idx = Number(rowEl.getAttribute('data-pidx'));
      const row = state && Array.isArray(state.primaryHistory) ? state.primaryHistory[idx] : null;
      if (row && row.call) handleStationTap(`p:${idx}:${String(row.call).toUpperCase()}`, row, row.call);
    };
    const onPrimaryListDblClick = (e) => {
      const rowEl = e.target && e.target.closest ? e.target.closest('.tm-p-row') : null;
      if (!rowEl || !pListEl || !pListEl.contains(rowEl)) return;
      const idx = Number(rowEl.getAttribute('data-pidx'));
      const row = state && Array.isArray(state.primaryHistory) ? state.primaryHistory[idx] : null;
      if (row && row.call) openQrzNewTab(row.call);
    };

    const enrichAndPatchPopup = (win, row) => {
      const svc = window.__tmServicesV2;
      if (!svc || !win || !row || !row.call) return;
      const cs = row.call;
      const buildMeta = (loc) => [
        row.id && row.id !== '0' ? `ID ${row.id}` : '',
        row.master && row.master !== '--' ? row.master : '',
        loc || row.location || ''
      ].filter(Boolean).join(' • ') || '—';

      if (!row.image && typeof svc.resolveQrzProfile === 'function') {
        svc.resolveQrzProfile(cs, (qrz) => {
          if (qrz && qrz.image) {
            row.image = qrz.image;
            patchTalkerPopup(win, { image: qrz.image });
          }
        });
      }

      if (!row.weather || !row.timezone) {
        const applyCoord = (coord, cityLabel) => {
          if (cityLabel) {
            row.location = cityLabel;
            patchTalkerPopup(win, { metaLine: buildMeta(cityLabel) });
          }
          if (coord && typeof svc.resolveWeather === 'function') {
            svc.resolveWeather(coord.lat, coord.lon, (wx) => {
              if (!wx) return;
              row.weather = wx;
              if (wx.timezone) row.timezone = wx.timezone;
              patchTalkerPopup(win, { weather: wx, timezone: wx.timezone });
            });
          }
        };
        if (typeof svc.resolveCallsignGeo === 'function') {
          svc.resolveCallsignGeo(cs, (exact) => {
            if (exact && exact.coord) {
              applyCoord(exact.coord, exact.city || '');
            } else if (typeof svc.lookupGeo === 'function') {
              const geo = svc.lookupGeo(cs);
              if (geo && geo.coord) applyCoord(geo.coord, geo.label || '');
            }
          });
        } else if (typeof svc.lookupGeo === 'function') {
          const geo = svc.lookupGeo(cs);
          if (geo && geo.coord) applyCoord(geo.coord, geo.label || '');
        }
      }
    };

    const onSecondaryListClick = (e) => {
      const tgBtn = e.target && e.target.closest ? e.target.closest('[data-promote]') : null;
      if (tgBtn && sListEl && sListEl.contains(tgBtn)) {
        e.stopPropagation();
        const tg = tgBtn.getAttribute('data-promote');
        if (tg) api.setPrimaryTg(tg);
        return;
      }
      const rowEl = e.target && e.target.closest ? e.target.closest('.tm-s-row') : null;
      if (!rowEl || !sListEl || !sListEl.contains(rowEl)) return;
      const linkEl = e.target && e.target.closest ? e.target.closest('a.tm-call-link') : null;
      if (linkEl) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
        e.preventDefault();
      }
      const idx = Number(rowEl.getAttribute('data-sidx'));
      const row = state && Array.isArray(state.secondaryHistory) ? state.secondaryHistory[idx] : null;
      if (row && row.call) handleStationTap(`s:${idx}:${String(row.call).toUpperCase()}`, row, row.call);
    };
    const onSecondaryListDblClick = (e) => {
      if (e.target && e.target.closest && e.target.closest('[data-promote]')) return;
      const rowEl = e.target && e.target.closest ? e.target.closest('.tm-s-row') : null;
      if (!rowEl || !sListEl || !sListEl.contains(rowEl)) return;
      const idx = Number(rowEl.getAttribute('data-sidx'));
      const row = state && Array.isArray(state.secondaryHistory) ? state.secondaryHistory[idx] : null;
      if (row && row.call) openQrzNewTab(row.call);
    };

    if (pListEl) {
      pListEl.addEventListener('click', onPrimaryListClick);
      pListEl.addEventListener('dblclick', onPrimaryListDblClick);
    }
    if (sListEl) {
      sListEl.addEventListener('click', onSecondaryListClick);
      sListEl.addEventListener('dblclick', onSecondaryListDblClick);
    }

    function tickTimes(s) {
      if (!s) return;
      if (s.active) {
        const lt = formatLocalTime(s.active.timezone);
        const timeEl = r('talkerTime');
        const dateEl = r('talkerDate');
        if (timeEl && timeEl.textContent !== lt.time) timeEl.textContent = lt.time;
        if (dateEl && dateEl.textContent !== lt.date) dateEl.textContent = lt.date;
      }
      if (s.pinned) {
        const plt = formatLocalTime(s.pinned.timezone);
        const wtEl = r('wTime');
        const wdEl = r('wDate');
        if (wtEl && wtEl.textContent !== plt.time) wtEl.textContent = plt.time;
        if (wdEl && wdEl.textContent !== plt.date) wdEl.textContent = plt.date;
      }
      if (pListEl && Array.isArray(s.primaryHistory) && s.primaryHistory.length > 0) {
        const nowMs = Date.now();
        pListEl.querySelectorAll('[data-dur-idx]').forEach((el) => {
          const idx = Number(el.getAttribute('data-dur-idx'));
          const row = s.primaryHistory[idx];
          if (row && row.isLive) {
            const next = `${Math.max(0, Math.floor((nowMs - row.ts) / 1000))}s`;
            if (el.textContent !== next) el.textContent = next;
          }
        });
        pListEl.querySelectorAll('[data-ago-idx]').forEach((el) => {
          const idx = Number(el.getAttribute('data-ago-idx'));
          const row = s.primaryHistory[idx];
          if (row && !row.isLive) {
            const next = formatAgo(row.ts);
            if (el.textContent !== next) el.textContent = next;
          }
        });
      }
      if (sListEl && Array.isArray(s.secondaryHistory) && s.secondaryHistory.length > 0) {
        const nowMs = Date.now();
        sListEl.querySelectorAll('[data-sdur-idx]').forEach((el) => {
          const idx = Number(el.getAttribute('data-sdur-idx'));
          const row = s.secondaryHistory[idx];
          if (row && row.isLive) {
            const started = row.startMs || row.ts || nowMs;
            const next = `${Math.max(0, Math.floor((nowMs - started) / 1000))}s`;
            if (el.textContent !== next) el.textContent = next;
          }
        });
        sListEl.querySelectorAll('[data-sago-idx]').forEach((el) => {
          const idx = Number(el.getAttribute('data-sago-idx'));
          const row = s.secondaryHistory[idx];
          if (row && !row.isLive) {
            const next = formatAgo(row.ts);
            if (el.textContent !== next) el.textContent = next;
          }
        });
      }
    }

    function renderData(s) {
      const hasSecondary = Array.isArray(s.secondaryTgs) && s.secondaryTgs.length > 0;
      const hasPinned = Boolean(s.pinned && s.pinned.call);
      if (tmRoot) {
        tmRoot.setAttribute('data-state', s.isTx ? 'tx' : 'idle');
        tmRoot.setAttribute('data-has-working', hasPinned ? '1' : '0');
      }
      if (tmBottom) tmBottom.classList.toggle('no-secondary', !hasSecondary);
      if (tabSecondaryBtn) {
        const secHasLive = (s.secondaryHistory || []).some(row => row && row.isLive);
        const tabSig = `${secHasLive ? 1 : 0}`;
        if (tabSig !== lastTabSecSig) {
          lastTabSecSig = tabSig;
          tabSecondaryBtn.classList.toggle('has-live', secHasLive);
        }
      }
      syncPanelTabs();

      const flagEl = r('flag');
      const dmrIdEl = r('dmrId');
      const dmrIdTextEl = r('dmrIdText');
      const dmrMasterEl = r('dmrMaster');
      const callEl = r('callsign');
      const nameEl = r('name');
      const locEl = r('location');
      const tgEl = r('tg');
      const timeEl = r('talkerTime');
      const dateEl = r('talkerDate');
      const wxEl = r('wxPill');
      const distBar = r('distBar');
      const distText = r('distText');
      const pList = pListEl;
      const sList = sListEl;

      const lbReady = Boolean(s.logbook && s.logbook.verified && (s.logbook.syncedCount > 0 || s.logbook.lastSyncMs > 0));
      const formatWbTitle = (info) => {
        if (!info) return 'Not worked yet in QRZ Logbook';
        const parts = [`Worked ${info.count}×`];
        if (info.lastDate) parts.push(`Last ${info.lastDate}`);
        const bm = [info.lastBand, info.lastSubmode || info.lastMode].filter(Boolean).join(' ');
        if (bm) parts.push(bm);
        if (info.confirmed) parts.push('Confirmed');
        return parts.join(' • ');
      };
      const applyWbBadge = (el, call, isRow) => {
        if (!el) return;
        if (!lbReady || !call || typeof api.getWorkedInfo !== 'function') {
          el.style.display = 'none';
          return;
        }
        const info = api.getWorkedInfo(call);
        el.style.display = 'inline-flex';
        el.className = `tm-wb-badge ${info ? 'is-worked' : 'is-new'}${isRow ? ' is-row' : ''}`;
        el.textContent = info ? '✓' : 'NEW';
        el.title = formatWbTitle(info);
      };
      const wbRowHtml = (call) => {
        if (!lbReady || !call || typeof api.getWorkedInfo !== 'function') return '';
        const info = api.getWorkedInfo(call);
        const cls = info ? 'is-worked' : 'is-new';
        const txt = info ? '✓' : 'NEW';
        const tip = escHtml(formatWbTitle(info));
        return `<span class="tm-wb-badge ${cls} is-row" title="${tip}">${txt}</span>`;
      };

      const heroWbEl = r('heroWbBadge');
      const workWbEl = r('workWbBadge');

      if (!s.primaryTg) {
        if (flagEl) flagEl.style.visibility = 'hidden';
        if (dmrIdEl) dmrIdEl.style.display = 'none';
        if (callEl) callEl.textContent = '—';
        if (heroWbEl) heroWbEl.style.display = 'none';
        if (nameEl) nameEl.textContent = 'Select a primary TG';
        if (locEl) locEl.textContent = 'No active TG filter selected.';
        if (tgEl) tgEl.textContent = 'TG —';
        if (timeEl) timeEl.textContent = '--:--';
        if (dateEl) dateEl.textContent = '—';
        if (wxEl) { wxEl.style.display = 'none'; wxSig = ''; }
        if (distBar) distBar.style.display = 'none';
        if (pList) {
          const emptySig = 'empty:no-primary';
          if (pListSig !== emptySig) {
            pListSig = emptySig;
            pList.innerHTML = '<div class="tm-empty">No primary TG selected.</div>';
          }
        }
      } else if (!s.active) {
        if (flagEl) flagEl.style.visibility = 'hidden';
        if (dmrIdEl) dmrIdEl.style.display = 'none';
        if (callEl) callEl.textContent = '—';
        if (heroWbEl) heroWbEl.style.display = 'none';
        if (nameEl) nameEl.textContent = 'Standby';
        if (locEl) locEl.textContent = `Listening on ${formatPrimaryPillLabel(s.primaryTg)}…`;
        if (tgEl) tgEl.textContent = formatHeroTgLabel(s, s.primaryTg);
        if (timeEl) timeEl.textContent = '--:--';
        if (dateEl) dateEl.textContent = '—';
        if (wxEl) { wxEl.style.display = 'none'; wxSig = ''; }
        if (distBar) distBar.style.display = 'none';
        if (pList && !s.primaryHistory.length) {
          const emptySig = `empty:wait:${s.primaryTg}`;
          if (pListSig !== emptySig) {
            pListSig = emptySig;
            pList.innerHTML = `<div class="tm-empty">Waiting for activity on ${escHtml(formatPrimaryPillLabel(s.primaryTg))}…</div>`;
          }
        }
      } else {
        const a = s.active;
        const lt = formatLocalTime(a.timezone);
        if (callEl && callEl.textContent !== a.cs) callEl.textContent = a.cs;
        applyWbBadge(heroWbEl, a.cs, false);
        if (nameEl && nameEl.textContent !== a.name) nameEl.textContent = a.name;
        if (locEl && locEl.textContent !== a.location) locEl.textContent = a.location;
        const tgTxt = formatHeroTgLabel(s, a.tgNum);
        if (tgEl && tgEl.textContent !== tgTxt) tgEl.textContent = tgTxt;
        if (timeEl && timeEl.textContent !== lt.time) timeEl.textContent = lt.time;
        if (dateEl && dateEl.textContent !== lt.date) dateEl.textContent = lt.date;
        if (wxEl) {
          if (a.weather) {
            const nextWxSig = `${a.weather.icon}|${a.weather.tempC}|${a.weather.desc || ''}`;
            wxEl.style.display = 'inline-flex';
            wxEl.style.alignItems = 'center';
            wxEl.style.gap = '6px';
            if (wxSig !== nextWxSig) {
              wxSig = nextWxSig;
              const tempF = Math.round((a.weather.tempC * 9) / 5 + 32);
              wxEl.innerHTML =
                `<span class="tm-wx-icon">${a.weather.icon}</span>` +
                `<span style="display:flex;flex-direction:column;align-items:flex-end;gap:1px;line-height:1;">` +
                  `<span class="tm-wx-temp">${a.weather.tempC}°C</span>` +
                  `<span class="tm-wx-f">${tempF}°F</span>` +
                `</span>`;
              wxEl.title = a.weather.desc || '';
            }
          } else {
            wxEl.style.display = 'none';
            wxSig = '';
          }
        }
        if (flagEl) {
          if (a.iso) {
            const nextSrc = `https://flagcdn.com/w160/${a.iso}.png`;
            if (lastFlagSrc !== nextSrc) {
              lastFlagSrc = nextSrc;
              flagEl.src = nextSrc;
            }
            flagEl.style.visibility = 'visible';
          } else {
            flagEl.style.visibility = 'hidden';
          }
        }
        if (dmrIdEl) {
          if (a.id && a.id !== '0') {
            dmrIdEl.style.display = 'flex';
            const idTxt = `DMR ID: ${a.id}`;
            if (dmrIdTextEl && !heroCopyTimer && dmrIdTextEl.textContent !== idTxt) dmrIdTextEl.textContent = idTxt;

            const masterText = cleanMaster(a.master || a.linkName || '');
            if (dmrMasterEl) {
              if (masterText) {
                if (dmrMasterEl.textContent !== masterText) {
                  dmrMasterEl.textContent = masterText;
                  dmrMasterEl.title = masterText;
                }
                dmrMasterEl.style.display = '';
              } else {
                dmrMasterEl.style.display = 'none';
              }
            }
          } else {
            dmrIdEl.style.display = 'none';
          }
        }
        if (distBar && distText) {
          distBar.style.display = 'inline';
          const distTxt = `${a.distKm.toLocaleString()} km • ${a.bearing}°`;
          if (distText.textContent !== distTxt) distText.textContent = distTxt;
        }
      }

      const wbStateSig = lbReady ? `1:${s.logbook.syncedCount}:${s.logbook.lastSyncMs}` : '0';

      if (pList && s.primaryHistory.length > 0) {
        const nextPSig = wbStateSig + '#' + s.primaryHistory
          .map(r => `${r.call}|${r.name}|${r.tgNum}|${r.iso || ''}|${r.isLive ? 1 : 0}|${r.dur || ''}|${r.ts || 0}`)
          .join(';');
        if (pListSig !== nextPSig) {
          pListSig = nextPSig;
          const nowMs = Date.now();
          pList.innerHTML = s.primaryHistory.map((row, idx) => {
            const durTxt = row.isLive ? `${Math.max(0, Math.floor((nowMs - row.ts) / 1000))}s` : row.dur;
            return `<div class="tm-p-row${row.isLive ? ' is-live' : ''}" data-pidx="${idx}" title="Click or tap to pin ${escHtml(row.call)} to Working card • Double-click or double-tap to open QRZ.com">
              <div class="tm-call-cell">
                ${row.iso ? `<img class="tm-row-flag" src="https://flagcdn.com/w40/${row.iso}.png" alt="" loading="lazy">` : '<span class="tm-row-flag"></span>'}
                <a class="tm-call-link tm-truncate" href="${qrzUrl(row.call)}" target="_blank" rel="noopener noreferrer" title="Double-click to open ${escHtml(row.call)} on QRZ.com">${row.call}</a>
                ${wbRowHtml(row.call)}
              </div>
              <div class="tm-truncate tm-p-name" data-pidx="${idx}">${escHtml(row.name)}</div>
              <div><span class="tm-tg-row-pill is-primary">${escHtml(formatRowTgLabel(row.tgNum))}</span></div>
              <div class="tm-right tm-mono"${row.isLive ? ` data-dur-idx="${idx}"` : ''}>${durTxt}</div>
              <div class="tm-right tm-mono${row.isLive ? ' tm-live-txt' : ''}"${!row.isLive ? ` data-ago-idx="${idx}"` : ''}>${row.isLive ? 'LIVE' : formatAgo(row.ts)}</div>
            </div>`;
          }).join('');
        } else {
          tickTimes(s);
        }
      }

      if (sList) {
        if (!hasSecondary) {
          const emptySig = 'empty:no-sec';
          if (sListSig !== emptySig) {
            sListSig = emptySig;
            sList.innerHTML = `<div class="tm-empty">No secondary TGs selected. Click TG(s) above to monitor more TGs.</div>`;
          }
        } else if (s.secondaryHistory.length === 0) {
          const emptySig = `empty:wait:${s.secondaryTgs.join(',')}`;
          if (sListSig !== emptySig) {
            sListSig = emptySig;
            sList.innerHTML = `<div class="tm-empty">Waiting on ${escHtml(s.secondaryTgs.map(formatRowTgLabel).join(', '))}…</div>`;
          }
        } else {
          const nextSSig = wbStateSig + '#' + s.secondaryHistory
            .map(r => `${r.call}|${r.name || ''}|${r.tgNum}|${r.iso || ''}|${r.isLive ? 1 : 0}|${r.dur || ''}|${r.ts || 0}`)
            .join(';');
          if (sListSig !== nextSSig) {
            sListSig = nextSSig;
            const nowMs = Date.now();
            sList.innerHTML = s.secondaryHistory.map((row, idx) => {
              const started = row.startMs || row.ts || nowMs;
              const durTxt = row.isLive ? `${Math.max(0, Math.floor((nowMs - started) / 1000))}s` : (row.dur || '—');
              const tgLabel = formatRowTgLabel(row.tgNum);
              return `<div class="tm-s-row${row.isLive ? ' is-live' : ''}" data-sidx="${idx}" title="Click or tap to pin ${escHtml(row.call)} to Working card • Double-click or double-tap to open QRZ.com">
                <div class="tm-call-cell">
                  ${row.iso ? `<img class="tm-row-flag" src="https://flagcdn.com/w40/${row.iso}.png" alt="" loading="lazy">` : '<span class="tm-row-flag"></span>'}
                  <a class="tm-call-link tm-truncate" href="${qrzUrl(row.call)}" target="_blank" rel="noopener noreferrer" title="Double-click to open ${escHtml(row.call)} on QRZ.com">${escHtml(row.call)}</a>
                  ${wbRowHtml(row.call)}
                </div>
                <div class="tm-truncate tm-s-name" data-sidx="${idx}">${escHtml(row.name || '—')}</div>
                <div><button type="button" class="tm-tg-row-pill tm-tg-row-btn is-secondary" data-promote="${escHtml(row.tgNum)}" title="Switch Primary to ${escHtml(tgLabel)}">${escHtml(tgLabel)}</button></div>
                <div class="tm-right tm-mono"${row.isLive ? ` data-sdur-idx="${idx}"` : ''}>${durTxt}</div>
                <div class="tm-right tm-mono${row.isLive ? ' tm-live-txt' : ''}"${!row.isLive ? ` data-sago-idx="${idx}"` : ''}>${row.isLive ? 'LIVE' : formatAgo(row.ts)}</div>
              </div>`;
            }).join('');
          } else {
            tickTimes(s);
          }
        }
      }

      if (workingCardEl) {
        if (!hasPinned) {
          workingCardEl.style.display = 'none';
          workingCardEl.classList.remove('is-tx');
          wWxSig = '';
        } else {
          const p = s.pinned;
          const pCall = String(p.call || '').toUpperCase();
          const aCall = s.active ? String(s.active.cs || '').toUpperCase() : '';
          const pId = p.id && p.id !== '0' ? String(p.id) : '';
          const aId = s.active && s.active.id && s.active.id !== '0' ? String(s.active.id) : '';
          const isPinnedTx = Boolean(s.isTx && s.active && ((aCall && aCall === pCall) || (pId && aId && pId === aId)));

          workingCardEl.style.display = '';
          workingCardEl.classList.toggle('is-tx', isPinnedTx);

          const wFlagEl = r('wFlag');
          const wDmrIdEl = r('wDmrId');
          const wCallEl = r('wCallsign');
          const wNameEl = r('wName');
          const wLocEl = r('wLocation');
          const wTgEl = r('wTg');
          const wTimeEl = r('wTime');
          const wDateEl = r('wDate');
          const wWxEl = r('wWxPill');

          const plt = formatLocalTime(p.timezone);
          const cleanM = cleanMaster(p.master);
          const qrzHref = qrzUrl(pCall);

          if (wCallEl) {
            if (wCallEl.textContent !== pCall) wCallEl.textContent = pCall;
            if (wCallEl.getAttribute('href') !== qrzHref) wCallEl.setAttribute('href', qrzHref);
          }
          applyWbBadge(workWbEl, pCall, false);
          if (wNameEl && wNameEl.textContent !== (p.name || '—')) wNameEl.textContent = p.name || '—';
          if (wTgEl) {
            const wTgTxt = p.tgNum ? formatHeroTgLabel(s, p.tgNum) : (cleanM || '—');
            if (wTgEl.textContent !== wTgTxt) wTgEl.textContent = wTgTxt;
          }
          if (wTimeEl && wTimeEl.textContent !== plt.time) wTimeEl.textContent = plt.time;
          if (wDateEl && wDateEl.textContent !== plt.date) wDateEl.textContent = plt.date;

          const locParts = [
            p.location || '',
            Number.isFinite(p.distKm) ? `${p.distKm.toLocaleString()} km` : '',
            Number.isFinite(p.bearing) ? `${p.bearing}°` : ''
          ].filter(Boolean);
          const wLocTxt = locParts.join(' · ') || '—';
          if (wLocEl && wLocEl.textContent !== wLocTxt) wLocEl.textContent = wLocTxt;

          if (wFlagEl) {
            if (p.iso) {
              const nextSrc = `https://flagcdn.com/w80/${p.iso}.png`;
              if (lastWFlagSrc !== nextSrc) {
                lastWFlagSrc = nextSrc;
                wFlagEl.src = nextSrc;
              }
              wFlagEl.style.visibility = 'visible';
            } else {
              wFlagEl.style.visibility = 'hidden';
            }
          }

          if (wDmrIdEl) {
            const idParts = [
              pId ? `ID ${pId}` : '',
              cleanM || ''
            ].filter(Boolean);
            if (idParts.length) {
              const idLine = idParts.join(' · ');
              wDmrIdEl.dataset.origLine = idLine;
              if (!workCopyTimer && wDmrIdEl.textContent !== idLine) {
                wDmrIdEl.textContent = idLine;
              }
              wDmrIdEl.title = pId ? `Click to copy DMR ID ${pId}` : idLine;
              wDmrIdEl.classList.toggle('tm-copy-dmr', Boolean(pId));
              wDmrIdEl.style.display = 'block';
            } else {
              wDmrIdEl.style.display = 'none';
            }
          }

          if (wWxEl) {
            if (p.weather) {
              const nextWxSig = `${p.weather.icon}|${p.weather.tempC}|${p.weather.desc || ''}`;
              wWxEl.style.display = 'inline-flex';
              if (wWxSig !== nextWxSig) {
                wWxSig = nextWxSig;
                const tempF = Math.round((p.weather.tempC * 9) / 5 + 32);
                wWxEl.innerHTML =
                  `<span class="tm-wx-icon">${p.weather.icon}</span>` +
                  `<span class="tm-wx-temp">${p.weather.tempC}°C</span>` +
                  `<span class="tm-wx-f">${tempF}°F</span>`;
                wWxEl.title = p.weather.desc || '';
              }
            } else {
              wWxEl.style.display = 'none';
              wWxSig = '';
            }
          }

          const rawImg = p.image ? String(p.image).trim().replace(/^http:\/\//i, 'https://') : '';
          const wwAvatarEl = r('wwAvatar');
          if (wwAvatarEl) wwAvatarEl.classList.toggle('is-circle', s.photoFrame === 'circle');
          if (wwPhotoEl && wwPhotoFallbackEl) {
            if (rawImg) {
              if (lastWwPhotoSrc !== rawImg) {
                lastWwPhotoSrc = rawImg;
                wwPhotoEl.src = rawImg;
              }
              wwPhotoEl.style.display = 'block';
              wwPhotoFallbackEl.style.display = 'none';
            } else {
              lastWwPhotoSrc = '';
              wwPhotoEl.style.display = 'none';
              wwPhotoFallbackEl.style.display = 'block';
            }
          }
          syncWorkingHeight();
        }
      }
    }

    const unsub = api.onUpdate((s) => {
      state = s;
      renderControls(s);
      renderData(s);
    });

    const clockEl = r('clock');
    if (clockEl) clockEl.textContent = formatClock(new Date());
    clockIv = setInterval(() => {
      if (document.hidden) return;
      const c = r('clock');
      if (c) c.textContent = formatClock(new Date());
      syncTopAlertBadge();
      if (state.active || state.pinned || state.primaryHistory.length || state.secondaryHistory.length) {
        tickTimes(state);
      }
    }, 1000);

    return function unmount() {
      unsub();
      if (clockIv) clearInterval(clockIv);
      if (toastTimer) clearTimeout(toastTimer);
      if (logAutoCloseTimer) clearTimeout(logAutoCloseTimer);
      if (heroCopyTimer) clearTimeout(heroCopyTimer);
      if (workCopyTimer) clearTimeout(workCopyTimer);
      if (heroCardEl) {
        heroCardEl.removeEventListener('click', onHeroCardClick);
        heroCardEl.removeEventListener('dblclick', onHeroCardDblClick);
        heroCardEl.removeEventListener('keydown', onHeroCardKeyDown);
      }
      if (heroDmrIdEl) {
        heroDmrIdEl.removeEventListener('click', onHeroDmrClick);
        heroDmrIdEl.removeEventListener('keydown', onHeroDmrKeyDown);
      }
      if (workDmrIdEl) {
        workDmrIdEl.removeEventListener('click', onWorkDmrClick);
        workDmrIdEl.removeEventListener('keydown', onWorkDmrKeyDown);
      }
      if (wCloseFab) wCloseFab.removeEventListener('click', onWorkClose);
      if (heroRo) heroRo.disconnect();
      if (wwPhotoEl) wwPhotoEl.removeEventListener('error', onWwPhotoError);
      if (pListEl) {
        pListEl.removeEventListener('click', onPrimaryListClick);
        pListEl.removeEventListener('dblclick', onPrimaryListDblClick);
      }
      if (sListEl) {
        sListEl.removeEventListener('click', onSecondaryListClick);
        sListEl.removeEventListener('dblclick', onSecondaryListDblClick);
      }
      if (primaryBadge) primaryBadge.removeEventListener('click', onPrimaryBadgeClick);
      if (tabPrimaryBadge) tabPrimaryBadge.removeEventListener('click', onPrimaryBadgeClick);
      if (secondaryBadge) secondaryBadge.removeEventListener('click', onSecondaryBadgeClick);
      if (tabSecondaryBadge) tabSecondaryBadge.removeEventListener('click', onSecondaryBadgeClick);
      if (secondaryAddBtn) secondaryAddBtn.removeEventListener('click', onSecondaryBadgeClick);
      if (listenBtn) listenBtn.removeEventListener('click', onListen);
      if (hoseClose) hoseClose.removeEventListener('click', closeHoseDrawer);
      if (hosePopout) hosePopout.removeEventListener('click', onHosePopout);
      if (alertTopBtn) alertTopBtn.removeEventListener('click', onAlertTopClick);
      if (qdHideTimer) { clearTimeout(qdHideTimer); qdHideTimer = null; }
      if (quickMenuBtn) quickMenuBtn.removeEventListener('click', onQuickMenuToggle);
      if (qdBackdrop) qdBackdrop.removeEventListener('click', onQdBackdropClick);
      if (qdInfoBtn) qdInfoBtn.removeEventListener('click', onQdInfoClick);
      if (qdBackBtn) qdBackBtn.removeEventListener('click', onQdBackClick);
      if (qdThemeGrid) qdThemeGrid.removeEventListener('click', onQdThemeGridClick);
      if (cfgBtn) cfgBtn.removeEventListener('click', openCfg);
      if (cfgCloseBtn) cfgCloseBtn.removeEventListener('click', closeCfg);
      if (cfgCancelBtn) cfgCancelBtn.removeEventListener('click', closeCfg);
      if (cfgSaveBtn) cfgSaveBtn.removeEventListener('click', saveCfg);
      if (cfgDetectBtn) cfgDetectBtn.removeEventListener('click', onDetectGrid);
      if (cfgPhotoFrameGroup) cfgPhotoFrameGroup.removeEventListener('click', onPhotoFrameSegClick);
      if (cfgLbEyeBtn) cfgLbEyeBtn.removeEventListener('click', onLbEyeClick);
      if (cfgLbTestBtn) cfgLbTestBtn.removeEventListener('click', onLbTestClick);
      if (cfgLbSyncBtn) cfgLbSyncBtn.removeEventListener('click', onLbSyncClick);
      if (cfgLbFullSyncBtn) cfgLbFullSyncBtn.removeEventListener('click', onLbFullSyncClick);
      if (cfgLbRetryBtn) cfgLbRetryBtn.removeEventListener('click', onLbRetryClick);
      if (cfgLbExportBtn) cfgLbExportBtn.removeEventListener('click', openExpModal);
      if (cfgLbRemember) cfgLbRemember.removeEventListener('change', onLbRememberChange);
      if (cfgLbDisconnectBtn) cfgLbDisconnectBtn.removeEventListener('click', onLbDisconnectClick);
      if (cfgLbKey) cfgLbKey.removeEventListener('keydown', onLbKeyKeyDown);
      if (cfgBackdrop) cfgBackdrop.removeEventListener('click', onBackdropClick);
      if (wLogBtn) wLogBtn.removeEventListener('click', onWorkLogClick);
      if (logCloseBtn) logCloseBtn.removeEventListener('click', closeLogModal);
      if (logCancelBtn) logCancelBtn.removeEventListener('click', closeLogModal);
      if (logConfirmBtn) logConfirmBtn.removeEventListener('click', onLogConfirmClick);
      if (logOpenExportBtn) logOpenExportBtn.removeEventListener('click', openExpModal);
      if (logNowBtn) logNowBtn.removeEventListener('click', onLogNowClick);
      if (logDate) logDate.removeEventListener('input', updateLogDupeBanner);
      if (logBand) logBand.removeEventListener('change', updateLogDupeBanner);
      if (logMode) logMode.removeEventListener('change', updateLogDupeBanner);
      if (logRstRcvdMeter) logRstRcvdMeter.removeEventListener('click', onLogRstRcvdClick);
      if (logRstSentMeter) logRstSentMeter.removeEventListener('click', onLogRstSentClick);
      if (logBackdrop) logBackdrop.removeEventListener('click', onLogBackdropClick);
      if (expCloseBtn) expCloseBtn.removeEventListener('click', closeExpModal);
      if (expCancelBtn) expCancelBtn.removeEventListener('click', closeExpModal);
      if (expDownloadBtn) expDownloadBtn.removeEventListener('click', onExpDownloadClick);
      if (expClearChk) expClearChk.removeEventListener('change', onExpClearChkChange);
      if (expClearBtn) expClearBtn.removeEventListener('click', onExpClearClick);
      if (expBackdrop) expBackdrop.removeEventListener('click', onExpBackdropClick);
      if (tgAddBtn) tgAddBtn.removeEventListener('click', onAddTgSubmit);
      if (tgNumInput) tgNumInput.removeEventListener('keydown', onTgPopInputKeyDown);
      if (tgLabelInput) tgLabelInput.removeEventListener('keydown', onTgPopInputKeyDown);
      if (tgPopClose) tgPopClose.removeEventListener('click', onTgPopClose);
      if (tgPopGrid) {
        tgPopGrid.removeEventListener('click', onTgPopGridClick);
        tgPopGrid.removeEventListener('keydown', onTgPopGridKeyDown);
      }
      if (tgPopover) tgPopover.remove();
      if (hoseDrawer) {
        if (hoseFrame) hoseFrame.src = 'about:blank';
        hoseDrawer.remove();
      }
      if (panelTabsEl) {
        panelTabsEl.removeEventListener('click', onPanelTabClick);
        panelTabsEl.removeEventListener('keydown', onPanelTabKeyDown);
        panelTabsEl.remove();
      }
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }

  window.__tmComponentsV2 = { mount };
})();
