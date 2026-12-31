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

  function formatPrimaryPillLabel(tg) {
    const clean = String(tg || '').trim();
    return clean ? `TG ${clean}` : 'TG —';
  }

  function formatHeroTgLabel(s, tg) {
    const clean = String(tg || '').trim();
    if (!clean) return 'TG —';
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

  function openTalkerPopup(row, activeFallback) {
    if (!row) return;
    const isSameAsActive = activeFallback &&
      String(activeFallback.cs || '').toUpperCase() === String(row.call || '').toUpperCase();
    const src = isSameAsActive ? { ...activeFallback, ...row } : row;

    const call = String(src.call || src.cs || '').toUpperCase();
    const name = src.name || '—';
    const iso = src.iso || '';
    const flagUrl = iso ? `https://flagcdn.com/w160/${iso}.png` : '';
    const dmrId =
      (row.id && row.id !== '0' ? row.id : '') ||
      (row.dmrId && row.dmrId !== '0' ? row.dmrId : '') ||
      (isSameAsActive && activeFallback.id && activeFallback.id !== '0' ? activeFallback.id : '');
    const master =
      (row.master && row.master !== '--' ? row.master : '') ||
      (isSameAsActive && (activeFallback.master || activeFallback.linkName)) ||
      '';
    const tgNum = src.tgNum || '';
    const slot = src.slot ? ` • TS${src.slot}` : '';
    const location = src.location || src.address || '';
    const wx = src.weather || null;
    const lt = formatLocalTime(src.timezone);

    const w = 600;
    const h = 400;
    const left = Math.max(0, Math.round((screen.width - w) / 2));
    const top = Math.max(0, Math.round((screen.height - h) / 2));

    const win = window.open(
      '',
      `tm_card_${call || 'info'}`,
      `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=no`
    );
    if (!win) return;

    win.document.open();
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escHtml(call)} — TalkMap</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: radial-gradient(circle at 50% 25%, #0a1628, #050a14 75%);
      color: #f1f5f9;
      font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
      padding: 20px;
      overflow: hidden;
    }
    .card {
      width: 100%;
      max-width: 560px;
      background: rgba(13, 24, 44, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.28);
      border-radius: 16px;
      padding: 22px 24px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
    }
    .top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }
    .left { min-width: 0; flex: 1; }
    .flag-row {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }
    .flag {
      width: 52px;
      height: 34px;
      object-fit: cover;
      border-radius: 4px;
      box-shadow: 0 4px 10px rgba(0,0,0,0.35);
    }
    .dmr-box {
      display: flex;
      flex-direction: column;
      gap: 1px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.8rem;
      line-height: 1.25;
      color: #94a3b8;
      border: 1px solid rgba(148, 163, 184, 0.25);
      padding: 4px 9px;
      border-radius: 6px;
      background: rgba(9, 17, 32, 0.82);
    }
    .call {
      font-size: 3rem;
      font-weight: 800;
      line-height: 1.02;
      background: linear-gradient(90deg, #7dd3fc, #38bdf8, #34d399);
      -webkit-background-clip: text;
      background-clip: text;
      -webkit-text-fill-color: transparent;
      color: #38bdf8;
    }
    .name {
      font-size: 1.35rem;
      font-weight: 600;
      margin-top: 8px;
      color: #f8fafc;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .right {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      text-align: right;
      flex-shrink: 0;
    }
    .tg {
      background: rgba(56, 189, 248, 0.14);
      border: 1px solid rgba(56, 189, 248, 0.4);
      color: #38bdf8;
      padding: 4px 11px;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 600;
      margin-bottom: 10px;
    }
    .wx {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 1.85rem;
      color: #f6c945;
      line-height: 1.1;
    }
    .wx-temps {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      line-height: 1;
    }
    .wx-f {
      font-size: 1rem;
      color: #b48b1d;
      opacity: 0.8;
      margin-top: 2px;
    }
    .time {
      margin-top: 6px;
      font-size: 1.15rem;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .date {
      font-size: 0.78rem;
      color: #94a3b8;
    }
    .bottom {
      margin-top: 14px;
      padding-top: 10px;
      border-top: 1px solid rgba(148, 163, 184, 0.18);
      font-size: 0.92rem;
      color: #cbd5e1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="top">
      <div class="left">
        <div class="flag-row">
          ${flagUrl ? `<img class="flag" src="${escHtml(flagUrl)}" alt="">` : ''}
          <div class="dmr-box">
            <span>${escHtml(dmrId ? `DMR ID: ${dmrId}` : 'DMR ID: —')}</span>
            ${master ? `<span>M: ${escHtml(master)}</span>` : ''}
          </div>
        </div>
        <div class="call">${escHtml(call)}</div>
        <div class="name">${escHtml(name)}</div>
      </div>
      <div class="right">
        ${tgNum ? `<div class="tg">TG ${escHtml(tgNum)}${escHtml(slot)}</div>` : ''}
        ${wx ? `<div class="wx"><span>${escHtml(wx.icon)}</span><div class="wx-temps"><span>${escHtml(wx.tempC)}°C</span><span class="wx-f">${escHtml(Math.round((wx.tempC * 9) / 5 + 32))}°F</span></div></div>` : ''}
        <div class="time">${escHtml(lt.time)}</div>
        <div class="date">${escHtml(lt.date)}</div>
      </div>
    </div>
    <div class="bottom">${escHtml(location || '—')}</div>
  </div>
</body>
</html>`);
    win.document.close();
    win.focus();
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
            gap: 4px !important;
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
          .tm-theme-wrap {
            position: relative;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
          }
          .tm-theme-icon {
            display: none;
            width: 16px;
            height: 16px;
            color: #ffffff;
            pointer-events: none;
          }
          .tm-top-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
          @media (max-width: 720px), (orientation: portrait) {
            .tm-theme-wrap {
              width: 26px;
              height: 26px;
              border-radius: 6px;
            }
            .tm-theme-wrap:hover {
              background: rgba(255, 255, 255, 0.08);
            }
            .tm-theme-icon {
              display: block;
            }
            .tm-topbar .tm-select {
              display: block !important;
              position: absolute !important;
              inset: 0 !important;
              width: 100% !important;
              height: 100% !important;
              padding: 0 !important;
              margin: 0 !important;
              opacity: 0 !important;
              cursor: pointer !important;
              -webkit-appearance: none !important;
              appearance: none !important;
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
            width: min(380px, 100%); background: var(--tm-popover-bg, #0f172a);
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
          .tm-cfg-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }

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
          .tm-p-row {
            grid-template-columns: minmax(0, 1.3fr) minmax(0, 1.1fr) 7.4ch 4.4ch 4.6ch !important;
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
            color: #f472b6 !important;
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
              grid-template-columns: minmax(0, 6fr) minmax(0, 4fr) !important;
            }
          }
          .tm-s-row {
            grid-template-columns: minmax(0, 1.3fr) minmax(0, 1.1fr) 5.6ch 4.6ch !important;
            gap: clamp(5px, 1vw, 10px) !important;
            padding: 5px 8px !important;
            font-size: clamp(0.76rem, 1.25vw, 0.88rem) !important;
            min-width: 0;
            width: 100%;
          }
          .tm-s-row .tm-call-cell {
            overflow: hidden;
          }
        </style>
        <div class="tm-topbar-wrap">
          <header class="tm-topbar" data-ref="topbar">
            <div class="tm-top-left">
              <div class="tm-brand" style="border-right:none;padding-right:0;">
                <span>((<span class="tm-brand-accent">•</span>))</span>
                <span>TalkMap</span><span class="tm-brand-accent">by A65IV</span>
              </div>
            </div>
            <div class="tm-top-center" data-ref="myCallsignBadge" style="display:none"></div>
            <div class="tm-top-right">
              <button class="tm-btn" data-ref="listenBtn" type="button" title="Open Hoseline audio">🔊</button>
              <span class="tm-theme-wrap" title="Color scheme">
                <svg class="tm-theme-icon" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="6 7 12 13 18 7"></polyline>
                  <polyline points="6 13 12 19 18 13"></polyline>
                </svg>
                <select class="tm-select" data-ref="themeSelect" title="Color scheme" aria-label="Color scheme"></select>
              </span>
              <div class="tm-home-meta" data-ref="homeMeta">
                <span data-ref="clock">--:--:--</span>
                <span class="tm-conn-dot" data-ref="connDot"></span>
              </div>
              <button class="tm-btn tm-alert-btn-top" data-ref="alertTopBtn" type="button" title="Callsign Alerts">
                <span>🔔</span>
                <span class="tm-alert-badge" data-ref="alertTopBadge">0</span>
              </button>
              <button class="tm-btn" data-ref="cfgBtn" type="button" title="Configuration">⚙️</button>
            </div>
          </header>

          <div class="tm-cfg-backdrop" data-ref="cfgBackdrop">
            <div class="tm-cfg-modal" role="dialog" aria-modal="true" aria-label="Configuration">
              <div class="tm-cfg-head">
                <span>Configuration</span>
                <button class="tm-btn" data-ref="cfgCloseBtn" type="button">✕</button>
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
              <div class="tm-cfg-actions">
                <button class="tm-btn" data-ref="cfgCancelBtn" type="button">Cancel</button>
                <button class="tm-btn active" data-ref="cfgSaveBtn" type="button">Save</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    if (slotHero) {
      slotHero.innerHTML = `
        <section class="tm-talker-card">
          <div class="tm-card-top">
            <div class="tm-card-left">
              <div class="tm-flag-row" style="align-items:stretch;">
                <img class="tm-flag" data-ref="flag" alt="" style="visibility:hidden">
                <div class="tm-dmrid" data-ref="dmrId" style="display:none;flex-direction:column;justify-content:center;align-items:flex-start;text-align:left;gap:1px;padding:2px 8px;min-width:0;max-width:190px;box-sizing:border-box;">
                  <div data-ref="dmrIdText" style="width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">DMR ID: —</div>
                  <div class="tm-dmrid-sub" data-ref="dmrMaster" style="display:none;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:0.85;"></div>
                </div>
              </div>
              <div class="tm-callsign" data-ref="callsign">—</div>
              <div class="tm-name" data-ref="name">Select a primary TG</div>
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

    const r = (name) => root.querySelector(`[data-ref="${name}"]`);
    const themeSel = r('themeSelect');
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
          : `Primary TG${s.primaryTg ? ` (active: TG ${s.primaryTg})` : ''}`;
      }

      const nextSig = `${openPicker}|${s.primaryTg || ''}|${(s.secondaryTgs || []).join(',')}|` +
        slots.map(ch => `${ch.tg}:${ch.label}`).join(';');
      if (lastTgPopSig !== nextSig) {
        lastTgPopSig = nextSig;
        if (!slots.length) {
          tgPopGrid.innerHTML = `<span class="tm-tg-chips-empty">No TGs added yet. Enter a TG # and label above.</span>`;
        } else {
          tgPopGrid.innerHTML = slots.map(ch => {
            const text = escHtml(formatChipLabel(ch));
            const tg = escHtml(ch.tg);
            const cls = isSecMode
              ? (s.secondaryTgs.includes(ch.tg) ? ' is-secondary' : ' is-dim')
              : (s.primaryTg === ch.tg ? ' is-primary' : '');
            const title = isSecMode
              ? `Click to toggle monitoring ${text}`
              : `Click to select ${text}`;
            return `<span class="tm-tg-chip${cls}" data-tg-chip="${tg}" role="button" tabindex="0" title="${title}">` +
              `<span>${text}</span>` +
              `<button type="button" class="tm-tg-chip-x" data-remove-tg="${tg}" title="Remove TG ${tg}" aria-label="Remove TG ${tg}">×</button>` +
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

    const onListen = () => {
      if (state.primaryTg) api.openHoseline(state.primaryTg);
    };
    const onAlertTopClick = () => {
      if (window.TalkMapAlert && typeof window.TalkMapAlert.openConfig === 'function') {
        window.TalkMapAlert.openConfig();
      }
    };
    const onThemeChange = () => {
      if (!themeSel) return;
      const val = themeSel.value;
      const host = root.host || document.getElementById('tmHost');
      if (host && host.setAttribute) host.setAttribute('data-theme', val);
      if (typeof api.setTheme === 'function') api.setTheme(val);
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

    const openCfg = () => {
      if (!cfgBackdrop) return;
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
      if (cfgLayout && cfgLayout.value !== s.layout && typeof api.setLayout === 'function') {
        api.setLayout(cfgLayout.value);
      }
      closeCfg();
    };
    const onBackdropClick = (e) => { if (e.target === cfgBackdrop) closeCfg(); };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (cfgBackdrop && cfgBackdrop.classList.contains('open')) closeCfg();
        else if (openPicker && tgPopover) {
          openPicker = null;
          editingSlot = null;
          tgPopover.classList.remove('open');
        }
      }
    };
    const onResize = () => {
      if (openPicker) {
        positionPopover(getVisibleAnchor(openPicker));
      }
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
    if (alertTopBtn) alertTopBtn.addEventListener('click', onAlertTopClick);
    if (themeSel) themeSel.addEventListener('change', onThemeChange);
    if (cfgBtn) cfgBtn.addEventListener('click', openCfg);
    if (cfgCloseBtn) cfgCloseBtn.addEventListener('click', closeCfg);
    if (cfgCancelBtn) cfgCancelBtn.addEventListener('click', closeCfg);
    if (cfgSaveBtn) cfgSaveBtn.addEventListener('click', saveCfg);
    if (cfgDetectBtn) cfgDetectBtn.addEventListener('click', onDetectGrid);
    if (cfgBackdrop) cfgBackdrop.addEventListener('click', onBackdropClick);
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);

    function renderControls(s) {
      const dot = r('connDot');
      if (dot) {
        dot.className = 'tm-conn-dot ' + (s.connState === 'live' ? 'live' : (s.connState === 'err' || s.connState === 'offline') ? 'err' : '');
      }

      if (myCallsignBadge) {
        const cs = String(s.myCallsign || '').trim().toUpperCase();
        if (myCallsignBadge.textContent !== cs) myCallsignBadge.textContent = cs;
        myCallsignBadge.style.display = cs ? 'inline-flex' : 'none';
      }

      if (themeSel) {
        const rawList = Array.isArray(s.themes) && s.themes.length ? s.themes : ['dark'];
        const list = rawList.map(t => String(t).trim().toLowerCase()).filter(Boolean);
        const sig = list.join('|');
        if (themeSel.dataset.optsSig !== sig) {
          themeSel.innerHTML = list
            .map(t => `<option value="${t}">${t.toUpperCase()}</option>`)
            .join('');
          themeSel.dataset.optsSig = sig;
        }
        const activeEl = (root && root.activeElement) || document.activeElement;
        const targetTheme = String(s.theme || '').trim().toLowerCase();
        if (targetTheme && activeEl !== themeSel && themeSel.value !== targetTheme) {
          if (list.includes(targetTheme)) {
            themeSel.value = targetTheme;
          }
        }
      }

      const primaryTxt = formatPrimaryPillLabel(s.primaryTg);
      if (primaryBadge && primaryBadge.textContent !== primaryTxt) {
        primaryBadge.textContent = primaryTxt;
      }
      if (tabPrimaryBadge && tabPrimaryBadge.textContent !== primaryTxt) {
        tabPrimaryBadge.textContent = primaryTxt;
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
    let pListSig = '';
    let sListSig = '';
    let wxSig = '';
    let lastFlagSrc = '';
    let lastTabSecSig = '';

    const onPrimaryListClick = (e) => {
      const target = e.target && e.target.closest ? e.target.closest('.tm-p-name') : null;
      if (!target || !pListEl || !pListEl.contains(target)) return;
      e.stopPropagation();
      const idx = Number(target.getAttribute('data-pidx'));
      const row = state && Array.isArray(state.primaryHistory) ? state.primaryHistory[idx] : null;
      if (row) openTalkerPopup(row, state.active);
    };

    const onSecondaryListClick = (e) => {
      const target = e.target && e.target.closest ? e.target.closest('.tm-s-row') : null;
      if (!target || !sListEl || !sListEl.contains(target)) return;
      const tg = target.getAttribute('data-promote');
      if (tg) api.setPrimaryTg(tg);
    };

    if (pListEl) pListEl.addEventListener('click', onPrimaryListClick);
    if (sListEl) sListEl.addEventListener('click', onSecondaryListClick);

    function tickTimes(s) {
      if (!s) return;
      if (s.active) {
        const lt = formatLocalTime(s.active.timezone);
        const timeEl = r('talkerTime');
        const dateEl = r('talkerDate');
        if (timeEl && timeEl.textContent !== lt.time) timeEl.textContent = lt.time;
        if (dateEl && dateEl.textContent !== lt.date) dateEl.textContent = lt.date;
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
      if (tmRoot) tmRoot.setAttribute('data-state', s.isTx ? 'tx' : 'idle');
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

      if (!s.primaryTg) {
        if (flagEl) flagEl.style.visibility = 'hidden';
        if (dmrIdEl) dmrIdEl.style.display = 'none';
        if (callEl) callEl.textContent = '—';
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
        if (nameEl) nameEl.textContent = 'Standby';
        if (locEl) locEl.textContent = `Listening on TG ${s.primaryTg}…`;
        if (tgEl) tgEl.textContent = formatHeroTgLabel(s, s.primaryTg);
        if (timeEl) timeEl.textContent = '--:--';
        if (dateEl) dateEl.textContent = '—';
        if (wxEl) { wxEl.style.display = 'none'; wxSig = ''; }
        if (distBar) distBar.style.display = 'none';
        if (pList && !s.primaryHistory.length) {
          const emptySig = `empty:wait:${s.primaryTg}`;
          if (pListSig !== emptySig) {
            pListSig = emptySig;
            pList.innerHTML = `<div class="tm-empty">Waiting for activity on TG ${s.primaryTg}…</div>`;
          }
        }
      } else {
        const a = s.active;
        const lt = formatLocalTime(a.timezone);
        if (callEl && callEl.textContent !== a.cs) callEl.textContent = a.cs;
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
                `<span style="display:flex;flex-direction:column;align-items:flex-end;line-height:1;">` +
                  `<span class="tm-wx-temp">${a.weather.tempC}°C</span>` +
                  `<span style="font-size:1rem;filter:brightness(0.72);margin-top:2px;font-weight:500;">${tempF}°F</span>` +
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
            if (dmrIdTextEl && dmrIdTextEl.textContent !== idTxt) dmrIdTextEl.textContent = idTxt;

            const masterText = a.master || a.linkName || '';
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

      if (pList && s.primaryHistory.length > 0) {
        const nextPSig = s.primaryHistory
          .map(r => `${r.call}|${r.name}|${r.tgNum}|${r.iso || ''}|${r.isLive ? 1 : 0}|${r.dur || ''}|${r.ts || 0}`)
          .join(';');
        if (pListSig !== nextPSig) {
          pListSig = nextPSig;
          const nowMs = Date.now();
          pList.innerHTML = s.primaryHistory.map((row, idx) => {
            const durTxt = row.isLive ? `${Math.max(0, Math.floor((nowMs - row.ts) / 1000))}s` : row.dur;
            return `<div class="tm-p-row${row.isLive ? ' is-live' : ''}">
              <div class="tm-call-cell">
                ${row.iso ? `<img class="tm-row-flag" src="https://flagcdn.com/w40/${row.iso}.png" alt="" loading="lazy">` : '<span class="tm-row-flag"></span>'}
                <a class="tm-call-link tm-truncate" href="${qrzUrl(row.call)}" target="_blank" rel="noopener noreferrer" title="Open ${row.call} on QRZ.com" onclick="event.stopPropagation()">${row.call}</a>
              </div>
              <div class="tm-truncate tm-p-name" data-pidx="${idx}" style="cursor:pointer;" title="Open ${row.call} card">${row.name}</div>
              <div class="tm-truncate tm-mono tm-master">TG ${row.tgNum}</div>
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
            sList.innerHTML = `<div class="tm-empty">Waiting on TG ${s.secondaryTgs.join(', ')}…</div>`;
          }
        } else {
          const nextSSig = s.secondaryHistory
            .map(r => `${r.call}|${r.name || ''}|${r.tgNum}|${r.iso || ''}|${r.isLive ? 1 : 0}|${r.ts || 0}`)
            .join(';');
          if (sListSig !== nextSSig) {
            sListSig = nextSSig;
            sList.innerHTML = s.secondaryHistory.map((row, idx) => `
              <div class="tm-s-row${row.isLive ? ' is-live' : ''}" data-promote="${row.tgNum}">
                <div class="tm-call-cell">
                  ${row.iso ? `<img class="tm-row-flag" src="https://flagcdn.com/w40/${row.iso}.png" alt="" loading="lazy">` : '<span class="tm-row-flag"></span>'}
                  <span class="tm-truncate">${row.call}</span>
                </div>
                <div class="tm-truncate">${escHtml(row.name || '—')}</div>
                <div class="tm-right tm-mono">${row.tgNum}</div>
                <div class="tm-right tm-mono${row.isLive ? ' tm-live-txt' : ''}"${!row.isLive ? ` data-sago-idx="${idx}"` : ''}>${row.isLive ? 'LIVE' : formatAgo(row.ts)}</div>
              </div>
            `).join('');
          } else {
            tickTimes(s);
          }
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
      if (state.active || state.primaryHistory.length || state.secondaryHistory.length) {
        tickTimes(state);
      }
    }, 1000);

    return function unmount() {
      unsub();
      if (clockIv) clearInterval(clockIv);
      if (pListEl) pListEl.removeEventListener('click', onPrimaryListClick);
      if (sListEl) sListEl.removeEventListener('click', onSecondaryListClick);
      if (primaryBadge) primaryBadge.removeEventListener('click', onPrimaryBadgeClick);
      if (tabPrimaryBadge) tabPrimaryBadge.removeEventListener('click', onPrimaryBadgeClick);
      if (secondaryBadge) secondaryBadge.removeEventListener('click', onSecondaryBadgeClick);
      if (tabSecondaryBadge) tabSecondaryBadge.removeEventListener('click', onSecondaryBadgeClick);
      if (secondaryAddBtn) secondaryAddBtn.removeEventListener('click', onSecondaryBadgeClick);
      if (listenBtn) listenBtn.removeEventListener('click', onListen);
      if (alertTopBtn) alertTopBtn.removeEventListener('click', onAlertTopClick);
      if (themeSel) themeSel.removeEventListener('change', onThemeChange);
      if (cfgBtn) cfgBtn.removeEventListener('click', openCfg);
      if (cfgCloseBtn) cfgCloseBtn.removeEventListener('click', closeCfg);
      if (cfgCancelBtn) cfgCancelBtn.removeEventListener('click', closeCfg);
      if (cfgSaveBtn) cfgSaveBtn.removeEventListener('click', saveCfg);
      if (cfgDetectBtn) cfgDetectBtn.removeEventListener('click', onDetectGrid);
      if (cfgBackdrop) cfgBackdrop.removeEventListener('click', onBackdropClick);
      if (tgAddBtn) tgAddBtn.removeEventListener('click', onAddTgSubmit);
      if (tgNumInput) tgNumInput.removeEventListener('keydown', onTgPopInputKeyDown);
      if (tgLabelInput) tgLabelInput.removeEventListener('keydown', onTgPopInputKeyDown);
      if (tgPopClose) tgPopClose.removeEventListener('click', onTgPopClose);
      if (tgPopGrid) {
        tgPopGrid.removeEventListener('click', onTgPopGridClick);
        tgPopGrid.removeEventListener('keydown', onTgPopGridKeyDown);
      }
      if (tgPopover) tgPopover.remove();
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
