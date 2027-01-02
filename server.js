import express from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const CALLSIGN_RE = /^[A-Z0-9/]{2,15}$/;

const app = express();

// Reinforce search-engine blocking & no-cache on owner admin page
app.use((req, res, next) => {
  if (req.path === '/admin.html' || req.path === '/admin' || req.path.startsWith('/admin/usage')) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
  }
  if (
    req.path === '/api/qrz' ||
    req.path.startsWith('/logbook/') ||
    req.path.startsWith('/eqsl/')
  ) {
    try { trackUsageFromHeadersNode(req); } catch {}
  }
  next();
});

const qrzCache = new Map();
let qrzCacheVersion = '2';
let cachedSessionKey = null;

function parseValidLatLon(rawLat, rawLon) {
  const lat = Number(rawLat);
  const lon = Number(rawLon);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180 ||
    (lat === 0 && lon === 0)
  ) {
    return null;
  }
  return { lat, lon };
}

function gridToLatLon(grid) {
  const g = String(grid || '').trim().toUpperCase();
  if (!/^[A-R]{2}[0-9]{2}([A-X]{2})?$/.test(g)) return null;
  const lonField = g.charCodeAt(0) - 65;
  const latField = g.charCodeAt(1) - 65;
  const lonSquare = Number(g[2]);
  const latSquare = Number(g[3]);
  let lon = -180 + lonField * 20 + lonSquare * 2;
  let lat = -90 + latField * 10 + latSquare;
  if (g.length === 6) {
    const lonSub = g.charCodeAt(4) - 65;
    const latSub = g.charCodeAt(5) - 65;
    lon += lonSub * (2 / 24) + 1 / 24;
    lat += latSub * (1 / 24) + 1 / 48;
  } else {
    lon += 1;
    lat += 0.5;
  }
  return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) };
}

function appendImageVersion(rawUrl, ver) {
  if (!rawUrl) return null;
  try {
    const u = new URL(String(rawUrl).trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (ver) u.searchParams.set('v', String(ver));
    return u.toString();
  } catch {
    return null;
  }
}

function readAdminKey(req) {
  const auth = String(req.headers.authorization || '').trim();
  if (/^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  return String(req.headers['x-admin-key'] || '').trim();
}

function verifyAdminKey(provided, expected) {
  const a = crypto.createHash('sha256').update(String(provided || ''), 'utf8').digest();
  const b = crypto.createHash('sha256').update(String(expected || ''), 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function extractTag(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
  return match ? match[1].trim() : null;
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function getQrzSessionKey() {
  const user = process.env.QRZ_USER;
  const pass = process.env.QRZ_PASS;
  if (!user || !pass) return null;

  const loginUrl = `https://xmldata.qrz.com/xml/current/?username=${encodeURIComponent(user)}&password=${encodeURIComponent(pass)}&agent=TalkMapProxy1.0`;
  const res = await fetch(loginUrl);
  const xml = await res.text();
  const match = xml.match(/<Key>([^<]+)<\/Key>/);
  return match ? match[1] : null;
}

// --- Live SVG Card (ported from worker.js) ---
app.get('/live-card.svg', async (req, res) => {
  const tg = String(req.query.tg || '91');
  const title = String(req.query.title || 'TalkMap Live');

  let call = 'LISTENING...';
  let name = 'BrandMeister DMR';
  let sub = `TG ${tg}`;
  let statusTxt = 'MONITORING';
  let statusColor = '#34d399';
  const timeTxt = new Date().toISOString().slice(11, 19) + ' UTC';

  try {
    const bmRes = await fetch('https://api.brandmeister.network/v2/lastheard?limit=25');
    if (bmRes.ok) {
      const rows = await bmRes.json();
      const list = Array.isArray(rows) ? rows : [];
      const match =
        list.find((r) => String(r.DestinationID || r.Talkgroup || '') === tg) ||
        list[0] ||
        null;

      if (match) {
        call = String(match.SourceCall || match.Callsign || 'UNKNOWN').toUpperCase();
        name = String(match.SourceName || match.Name || 'DMR Operator');
        const dest = match.DestinationID || match.Talkgroup || tg;
        const slot = match.Slot ? `TS${match.Slot}` : '';
        sub = `TG ${dest}${slot ? ' • ' + slot : ''}`;
        const isLive = !match.Stop || match.Stop === 0;
        statusTxt = isLive ? 'LIVE NOW' : 'LAST HEARD';
        statusColor = isLive ? '#ef4444' : '#34d399';
      }
    }
  } catch {
    statusTxt = 'OFFLINE';
    statusColor = '#94a3b8';
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="148" viewBox="0 0 640 148">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1220"/>
      <stop offset="100%" stop-color="#111c33"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="638" height="146" rx="14" fill="url(#bg)" stroke="#334155" stroke-width="2"/>
  <rect x="1" y="1" width="638" height="34" rx="14" fill="#0f172a"/>
  <rect x="1" y="20" width="638" height="15" fill="#0f172a"/>
  <line x1="1" y1="35" x2="639" y2="35" stroke="#1e293b" stroke-width="1"/>
  <text x="18" y="23" font-family="Segoe UI, Arial, sans-serif" font-size="13" font-weight="700" fill="#e2e8f0">${escapeXml(title)} <tspan fill="#38bdf8">by A65IV</tspan></text>
  <circle cx="536" cy="18" r="5" fill="${statusColor}"/>
  <text x="548" y="22" font-family="Segoe UI, Arial, sans-serif" font-size="11" font-weight="700" fill="${statusColor}">${escapeXml(statusTxt)}</text>
  <text x="20" y="92" font-family="Segoe UI, Arial, sans-serif" font-size="42" font-weight="700" fill="#38bdf8">${escapeXml(call)}</text>
  <text x="22" y="120" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="500" fill="#f1f5f9">${escapeXml(name)}</text>
  <rect x="468" y="54" width="150" height="32" rx="8" fill="#0c4a6e" fill-opacity="0.45" stroke="#38bdf8" stroke-width="1"/>
  <text x="543" y="75" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700" fill="#7dd3fc">${escapeXml(sub)}</text>
  <text x="618" y="120" text-anchor="end" font-family="monospace" font-size="12" fill="#94a3b8">${escapeXml(timeTxt)}</text>
</svg>`;

  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.send(svg);
});

// --- REF030 D-STAR Last Heard JSON Proxy (8s in-memory cache) ---
const ref030Cache = new Map();
const REF030_TTL_MS = 8000;

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#x27;/gi, "'");
}

function parseRef030LastHeard(html, moduleFilter) {
  const markerIdx = html.search(/Last\s+Heard/i);
  const slice = markerIdx >= 0 ? html.slice(markerIdx) : html;
  const tblMatch = slice.match(/<table\b[^>]*>([\s\S]*?)<\/table>/i);
  const entries = [];
  if (!tblMatch) return entries;

  const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm;
  while ((rm = rowRegex.exec(tblMatch[1])) !== null) {
    const cellMatches = [...rm[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
    if (cellMatches.length < 4) continue;
    const callHtml = cellMatches[0][1];
    const rawCall = decodeHtmlEntities(callHtml.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().toUpperCase();
    if (!rawCall || rawCall === 'CALLSIGN') continue;
    const call = rawCall.split(/\s+/)[0].replace(/[^A-Z0-9/]/g, '');
    if (!call) continue;

    const mod = decodeHtmlEntities(cellMatches[2][1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, '').toUpperCase();
    if (moduleFilter !== 'ALL' && mod !== moduleFilter) continue;

    const msg = decodeHtmlEntities(cellMatches[1][1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const timeRaw = decodeHtmlEntities(cellMatches[3][1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const tm = timeRaw.match(/(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
    const tsMs = tm
      ? Date.UTC(Number(tm[1]), Number(tm[2]) - 1, Number(tm[3]), Number(tm[4]), Number(tm[5]), Number(tm[6]))
      : 0;

    let lat = null;
    let lon = null;
    const coordMatch = callHtml.match(/q=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i);
    if (coordMatch) {
      const pLat = Number(coordMatch[1]);
      const pLon = Number(coordMatch[2]);
      if (Number.isFinite(pLat) && Number.isFinite(pLon) && (pLat !== 0 || pLon !== 0)) {
        lat = pLat;
        lon = pLon;
      }
    }

    entries.push({ call, message: msg, module: mod, timeUtc: timeRaw, tsMs, lat, lon });
  }
  return entries;
}

app.get('/api/ref030', async (req, res) => {
  const moduleFilter = String(req.query.module || 'C').trim().toUpperCase().slice(0, 1) || 'C';
  const cached = ref030Cache.get(moduleFilter);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader('X-Cache', 'HIT');
    return res.json(cached.data);
  }
  try {
    const upstream = await fetch('http://ref030.dstargateway.org/');
    if (!upstream.ok) {
      return res.status(502).json({ error: `REF030 upstream HTTP ${upstream.status}`, entries: [] });
    }
    const html = await upstream.text();
    const data = {
      module: moduleFilter,
      source: 'ref030.dstargateway.org',
      fetchedAt: Date.now(),
      entries: parseRef030LastHeard(html, moduleFilter),
    };
    ref030Cache.set(moduleFilter, { data, expiresAt: Date.now() + REF030_TTL_MS });
    res.setHeader('X-Cache', 'MISS');
    return res.json(data);
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'REF030 fetch failed',
      entries: [],
    });
  }
});

async function fetchQrzProfile(call, imgVer) {
  if (!cachedSessionKey) {
    cachedSessionKey = await getQrzSessionKey();
  }
  if (!cachedSessionKey) {
    return { status: 502, error: 'QRZ authentication failed' };
  }

  let lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
  let xml = await (await fetch(lookupUrl)).text();

  if (xml.includes('<Error>Session Timeout') || xml.includes('<Error>Invalid session key')) {
    cachedSessionKey = await getQrzSessionKey();
    if (!cachedSessionKey) {
      return { status: 502, error: 'QRZ re-authentication failed' };
    }
    lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
    xml = await (await fetch(lookupUrl)).text();
  }

  const error = extractTag(xml, 'Error');
  if (error) {
    return { status: 404, error };
  }

  const grid = extractTag(xml, 'grid');
  const exactCoord = parseValidLatLon(extractTag(xml, 'lat'), extractTag(xml, 'lon'));
  const gridCoord = !exactCoord && grid ? gridToLatLon(grid) : null;
  const finalCoord = exactCoord || gridCoord;
  const rawImage = extractTag(xml, 'image');
  const payload = {
    call: extractTag(xml, 'call') || call,
    fname: extractTag(xml, 'fname'),
    name: extractTag(xml, 'name'),
    nickname: extractTag(xml, 'nickname'),
    addr2: extractTag(xml, 'addr2'),
    state: extractTag(xml, 'state'),
    country: extractTag(xml, 'country'),
    land: extractTag(xml, 'land'),
    ccode: extractTag(xml, 'ccode'),
    dxcc: extractTag(xml, 'dxcc'),
    grid: grid || null,
    lat: finalCoord ? finalCoord.lat : null,
    lon: finalCoord ? finalCoord.lon : null,
    coordSource: exactCoord ? 'qrz' : gridCoord ? 'grid' : null,
    timezone: extractTag(xml, 'TimeZone'),
    gmtOffset: extractTag(xml, 'GMTOffset'),
    cqzone: extractTag(xml, 'cqzone'),
    ituzone: extractTag(xml, 'ituzone'),
    moddate: extractTag(xml, 'moddate'),
    image: imgVer ? appendImageVersion(rawImage, imgVer) : rawImage,
    ...(imgVer ? { imgVer: String(imgVer) } : {}),
  };

  return { status: 200, payload };
}

// Strictly internal: reads <email> from QRZ XML solely for sending verification codes.
// Never expose raw email addresses via any API response or log.
async function lookupQrzEmailForCall(call) {
  if (!process.env.QRZ_USER || !process.env.QRZ_PASS) {
    return {
      ok: false,
      status: 503,
      error: 'QRZ XML lookup credentials are not configured on this server (set QRZ_USER and QRZ_PASS).',
    };
  }
  if (!cachedSessionKey) {
    cachedSessionKey = await getQrzSessionKey();
  }
  if (!cachedSessionKey) {
    return { ok: false, status: 502, error: 'QRZ XML authentication failed.' };
  }

  let lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
  let xml = await (await fetch(lookupUrl)).text();

  if (xml.includes('<Error>Session Timeout') || xml.includes('<Error>Invalid session key')) {
    cachedSessionKey = await getQrzSessionKey();
    if (!cachedSessionKey) {
      return { ok: false, status: 502, error: 'QRZ XML re-authentication failed.' };
    }
    lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
    xml = await (await fetch(lookupUrl)).text();
  }

  const err = extractTag(xml, 'Error');
  if (err) {
    return { ok: false, status: 404, error: `QRZ lookup failed for ${call}. Check that the callsign exists on QRZ.com.` };
  }
  const email = String(extractTag(xml, 'email') || '').trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      ok: false,
      status: 404,
      error: `No email address is publicly listed on QRZ.com for ${call}. Make sure your email is listed on QRZ or use an optional QRZ Logbook API key in Settings.`,
    };
  }
  return { ok: true, email };
}


// --- QRZ XML Lookup Proxy (ported from worker.js, in-memory cache) ---
app.get('/api/qrz', async (req, res) => {
  const call = String(req.query.call || '').trim().toUpperCase();
  if (!call || !CALLSIGN_RE.test(call)) {
    return res.status(400).json({ error: 'Invalid or missing ?call=' });
  }

  if (!process.env.QRZ_USER || !process.env.QRZ_PASS) {
    return res.status(404).json({
      call,
      error: 'QRZ credentials not configured (set QRZ_USER and QRZ_PASS)',
      image: null,
    });
  }

  const cached = qrzCache.get(call);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader('X-Cache', 'HIT');
    return res.json(cached.data);
  }

  try {
    const result = await fetchQrzProfile(call, null);
    if (result.status !== 200) {
      return res.status(result.status).json({ call, error: result.error, image: null });
    }

    qrzCache.set(call, {
      data: result.payload,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    res.setHeader('X-Cache', 'MISS');
    return res.json(result.payload);
  } catch (err) {
    return res.status(502).json({
      call,
      error: err instanceof Error ? err.message : 'QRZ lookup failed',
      image: null,
    });
  }
});

// --- Owner-Only QRZ Photo Cache Purge (no public CORS, fail-closed) ---
app.post('/admin/purge-qrz', express.json({ limit: '4kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const expectedKey = String(process.env.ADMIN_CACHE_KEY || '').trim();
  if (!expectedKey) {
    return res.status(503).json({ error: 'Admin purge disabled (ADMIN_CACHE_KEY not configured)' });
  }

  const providedKey = readAdminKey(req);
  if (!providedKey || !verifyAdminKey(providedKey, expectedKey)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const scope = String(body.scope || '').trim().toLowerCase();

  if (scope === 'all') {
    const clearedCount = qrzCache.size;
    qrzCache.clear();
    qrzCacheVersion = String(Date.now());
    return res.json({
      ok: true,
      action: 'purge_all',
      clearedCount,
      cacheVersion: qrzCacheVersion,
    });
  }

  const call = String(body.call || '').trim().toUpperCase();
  if (!call || !CALLSIGN_RE.test(call)) {
    return res.status(400).json({ error: 'Provide a valid "call" or { "scope": "all" }' });
  }

  const deleted = qrzCache.delete(call);
  const shouldRefetch = body.refetch !== false;

  if (!shouldRefetch) {
    return res.json({
      ok: true,
      action: 'purge_call',
      call,
      deleted,
      refetched: false,
      cacheVersion: qrzCacheVersion,
    });
  }

  if (!process.env.QRZ_USER || !process.env.QRZ_PASS) {
    return res.json({
      ok: true,
      action: 'purge_call',
      call,
      deleted,
      refetched: false,
      cacheVersion: qrzCacheVersion,
      note: 'QRZ credentials not configured locally; cache entry cleared.',
    });
  }

  try {
    const imgVer = String(Date.now());
    const result = await fetchQrzProfile(call, imgVer);
    if (result.status !== 200) {
      return res.json({
        ok: true,
        action: 'purge_call',
        call,
        deleted,
        refetched: false,
        cacheVersion: qrzCacheVersion,
        error: result.error,
      });
    }

    qrzCache.set(call, {
      data: result.payload,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return res.json({
      ok: true,
      action: 'purge_call',
      call,
      deleted,
      refetched: true,
      cacheVersion: qrzCacheVersion,
      image: result.payload.image,
      imgVer,
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      action: 'purge_call',
      call,
      deleted,
      error: err instanceof Error ? err.message : 'QRZ refetch failed',
    });
  }
});

// --- Stateless BYOAK QRZ Logbook Relay (never stores/logs keys; no DELETE) ---
function readLogbookKey(req) {
  const key = String(req.headers['x-qrz-logbook-key'] || '').trim();
  if (!key || key.length > 64 || !/^[A-Za-z0-9-]+$/.test(key)) return null;
  return key;
}

const QRZ_KNOWN_KEYS = 'RESULT|STATUS|REASON|COUNT|CONFIRMED|CONFIRM|DXCC_COUNT|DXCC|LOGID|LOGIDS|DATA|EXTENDED|CALLSIGN|CALL|USER|BOOKID|BOOK_NAME|BOOK|LOGBOOK|MODE|SUBMODE|OPTION|NAME|START_DATE|END_DATE|OWNER|TOTAL|ACTION|MESSAGE|ERROR|ADIF';
const QRZ_KV_SPLIT_RE = /[\r\n]*&(?=[A-Za-z][A-Za-z0-9_]*=)|[\r\n]+(?=[A-Za-z][A-Za-z0-9_]*=)/;

function parseQrzKvResponse(rawText) {
  const out = {};
  const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!text) return out;

  // Separate ADIF payload first so its contents are never split or decoded as URL params
  let head = text;
  const adifMatch = text.match(/(?:^|[&\r\n]|&amp;)ADIF=/i);
  if (adifMatch) {
    const idx = adifMatch.index;
    const prefixLen = adifMatch[0].length;
    head = text.slice(0, idx);
    let adifVal = text.slice(idx + prefixLen);
    const tailMatch = adifVal.match(/(?:&amp;|&)(?=(?:RESULT|STATUS|REASON|EXTENDED|LOGID|LOGIDS|COUNT)=)/i);
    if (tailMatch && tailMatch.index > 0) {
      const sepLen = /^&amp;/i.test(tailMatch[0]) ? 5 : 1;
      const tail = adifVal.slice(tailMatch.index + sepLen);
      adifVal = adifVal.slice(0, tailMatch.index);
      head = head ? `${head}&${tail}` : tail;
    }
    out.ADIF = adifVal;
  }

  // Normalize HTML-escaped ampersands only in non-ADIF header fields
  head = head.replace(/&amp;(?=[A-Za-z][A-Za-z0-9_]*=)/gi, '&');

  const parts = head.split(QRZ_KV_SPLIT_RE);
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim().toUpperCase();
    const v = part.slice(eq + 1);
    try {
      out[k] = decodeURIComponent(v.replace(/\+/g, ' ')).trim();
    } catch {
      out[k] = v.trim();
    }
  }

  if (out.DATA && typeof out.DATA === 'string' && out.DATA.includes('=')) {
    const nestedParts = out.DATA.split(/[&\r\n,;]+/);
    for (const np of nestedParts) {
      const neq = np.indexOf('=');
      if (neq <= 0) continue;
      const nk = np.slice(0, neq).trim().toUpperCase();
      if (!out[nk]) out[nk] = np.slice(neq + 1).trim();
    }
  }
  return out;
}

function getQrzResultStatus(kv) {
  const resVal = String(kv.RESULT || '').trim().toUpperCase();
  const stVal = String(kv.STATUS || '').trim().toUpperCase();
  if (resVal === 'OK' || stVal === 'OK') return 'OK';
  if (resVal === 'AUTH' || stVal === 'AUTH') return 'AUTH';
  return resVal || stVal || '';
}

function buildSanitizedPreview(rawText, apiKey) {
  let s = String(rawText || '').replace(/[\r\n\t]+/g, ' ').trim();
  if (apiKey) {
    s = s.split(apiKey).join('[REDACTED]');
  }
  s = s.replace(/\bKEY=[^&\s]+/gi, 'KEY=[REDACTED]');
  return s.slice(0, 160);
}

function formatQrzError(kv, httpStatus, fallback) {
  let reason = String(kv.REASON || '').replace(/&EXTENDED=.*$/i, '').trim();
  const wrapped = reason.match(/REASON:\s*([\s\S]*?)(?:\s+EXTENDED:\s*([\s\S]*))?$/i);
  if (wrapped) {
    const main = String(wrapped[1] || '').trim();
    const ext = String(wrapped[2] || '').trim();
    reason = ext ? `${main} (${ext})` : main;
  }
  if (reason) return reason;
  const errField = String(kv.ERROR || kv.MESSAGE || '').trim();
  if (errField) return errField;
  const extField = String(kv.EXTENDED || '').trim();
  if (extField) return extField;
  if (fallback) return fallback;
  return `QRZ Logbook request failed (HTTP ${httpStatus}).`;
}

function parseAdifRecords(adifRaw) {
  let raw = String(adifRaw || '');
  if (!raw.trim()) return [];
  if (!/<[a-z0-9_]+:\d+/i.test(raw) && /%3c/i.test(raw)) {
    try {
      raw = decodeURIComponent(raw.replace(/\+/g, ' '));
    } catch {
      // Keep original string if malformed percent-encoding
    }
  }
  const unescaped = decodeHtmlEntities(raw);
  const bodyStart = unescaped.search(/<eoh>/i);
  const body = bodyStart >= 0 ? unescaped.slice(bodyStart + 5) : unescaped;
  const chunks = body.split(/<eor>/i);
  const records = [];
  const fieldRe = /<([a-z0-9_]+):(\d+)(?::[a-z])?>/gi;
  const nextTagRe = /<[a-z0-9_]+:\d+(?::[a-z])?>/i;
  for (const chunk of chunks) {
    if (!chunk || !chunk.trim()) continue;
    const rec = {};
    let m;
    fieldRe.lastIndex = 0;
    while ((m = fieldRe.exec(chunk)) !== null) {
      const name = m[1].toLowerCase();
      const len = Number(m[2]);
      if (!Number.isFinite(len) || len < 0 || len > 4096) continue;
      const start = m.index + m[0].length;
      const expectedEnd = start + len;
      const candidate = chunk.slice(start, expectedEnd);
      const afterSlice = chunk.slice(expectedEnd);
      const endsCleanly = expectedEnd >= chunk.length || /^\s*</.test(afterSlice);
      const containsTag = nextTagRe.test(candidate);
      if (endsCleanly && !containsTag) {
        rec[name] = candidate.trim();
        fieldRe.lastIndex = expectedEnd;
      } else {
        const rest = chunk.slice(start);
        const nt = nextTagRe.exec(rest);
        if (nt) {
          rec[name] = rest.slice(0, nt.index).trim();
          fieldRe.lastIndex = start + nt.index;
        } else {
          rec[name] = rest.trim();
          fieldRe.lastIndex = chunk.length;
        }
      }
    }
    if (rec.call) {
      records.push({
        call: rec.call.toUpperCase(),
        qso_date: rec.qso_date || '',
        time_on: rec.time_on || '',
        band: rec.band || '',
        mode: rec.mode || '',
        submode: rec.submode || '',
        freq: rec.freq || '',
        comment: rec.comment || rec.comments || rec.note || rec.notes || '',
        name: rec.name || '',
        gridsquare: rec.gridsquare || '',
        qth: rec.qth || '',
        country: rec.country || '',
        dxcc: rec.dxcc || '',
        logid: rec.app_qrzlog_logid || rec.logid || '',
        confirmed: String(rec.app_qrzlog_status || rec.qsl_rcvd || '').toUpperCase(),
      });
    }
  }
  return records;
}

function adifField(name, val) {
  const clean = String(val || '').replace(/[\r\n]+/g, ' ').trim();
  if (!clean) return '';
  return `<${name}:${clean.length}>${clean}`;
}

function buildAdifFromQso(qso) {
  if (!qso || typeof qso !== 'object') return null;
  const call = String(qso.call || '').trim().toUpperCase();
  if (!CALLSIGN_RE.test(call)) return null;
  const qsoDate = String(qso.qso_date || '').replace(/\D/g, '').slice(0, 8);
  const timeOn = String(qso.time_on || '').replace(/\D/g, '').slice(0, 6);
  const mode = String(qso.mode || '').trim().toUpperCase().slice(0, 24);
  if (qsoDate.length !== 8 || timeOn.length < 4 || !mode) return null;

  const fields = [
    adifField('CALL', call),
    adifField('QSO_DATE', qsoDate),
    adifField('TIME_ON', timeOn),
    adifField('BAND', String(qso.band || '').trim().slice(0, 12)),
    adifField('MODE', mode),
    adifField('SUBMODE', String(qso.submode || '').trim().toUpperCase().slice(0, 24)),
    adifField('FREQ', String(qso.freq || '').replace(/[^0-9.]/g, '').slice(0, 14)),
    adifField('TX_PWR', String(qso.tx_pwr || '').replace(/[^0-9.]/g, '').slice(0, 10)),
    adifField('RST_SENT', String(qso.rst_sent || '59').trim().slice(0, 8)),
    adifField('RST_RCVD', String(qso.rst_rcvd || '59').trim().slice(0, 8)),
    adifField('NAME', String(qso.name || '').trim().slice(0, 64)),
    adifField('GRIDSQUARE', String(qso.gridsquare || '').trim().toUpperCase().slice(0, 10)),
    adifField('QTH', String(qso.qth || '').trim().slice(0, 80)),
    adifField('COUNTRY', String(qso.country || '').trim().slice(0, 64)),
    adifField('MY_GRIDSQUARE', String(qso.my_gridsquare || '').trim().toUpperCase().slice(0, 10)),
    adifField('STATION_CALLSIGN', String(qso.station_callsign || '').trim().toUpperCase().slice(0, 16)),
    adifField('COMMENT', String(qso.comment || '').replace(/\s*(?:\u00C2\u00B7|\u00B7)\s*/g, ' - ').trim().slice(0, 200)),
  ].filter(Boolean);

  return fields.join(' ') + ' <EOR>';
}

async function callQrzLogbookApi(paramsObj) {
  const body = new URLSearchParams(paramsObj);
  const res = await fetch('https://logbook.qrz.com/api', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'TalkMap/3.0',
    },
    body: body.toString(),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, raw: text, kv: parseQrzKvResponse(text) };
}

app.post('/logbook/status', express.json({ limit: '4kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const apiKey = readLogbookKey(req);
  if (!apiKey) {
    return res.status(400).json({ ok: false, error: 'Missing or invalid X-QRZ-Logbook-Key header' });
  }
  try {
    const upstream = await callQrzLogbookApi({ KEY: apiKey, ACTION: 'STATUS' });
    const st = getQrzResultStatus(upstream.kv);
    const hasMeta = Boolean(
      upstream.kv.COUNT !== undefined ||
      upstream.kv.CONFIRM !== undefined ||
      upstream.kv.CONFIRMED !== undefined ||
      upstream.kv.DXCC_COUNT !== undefined ||
      upstream.kv.CALLSIGN ||
      upstream.kv.OWNER ||
      upstream.kv.BOOKID ||
      upstream.kv.BOOK_NAME
    );
    const isOk = st === 'OK' || (!st && upstream.status === 200 && hasMeta && !upstream.kv.REASON && !upstream.kv.ERROR);
    if (!isOk) {
      const keys = Object.keys(upstream.kv).filter((k) => k !== 'ADIF');
      const preview = buildSanitizedPreview(upstream.raw, apiKey);
      const fallback = st === 'AUTH'
        ? 'Invalid QRZ Logbook API key or XML Logbook Data subscription required.'
        : `QRZ Logbook status check failed (HTTP ${upstream.status}${st ? `, status=${st}` : ''}${keys.length ? `, keys=[${keys.join(',')}]` : ''}${preview ? `, body="${preview}"` : ''}).`;
      return res.status(st === 'AUTH' ? 401 : 400).json({
        ok: false,
        status: st || 'FAIL',
        error: formatQrzError(upstream.kv, upstream.status, fallback),
      });
    }
    const count = Number(String(upstream.kv.COUNT || upstream.kv.CONFIRM || '0').replace(/\D/g, '')) || 0;
    return res.json({
      ok: true,
      status: 'OK',
      callsign: String(upstream.kv.CALLSIGN || upstream.kv.CALL || upstream.kv.OWNER || '').trim().toUpperCase(),
      bookName: String(upstream.kv.BOOK_NAME || '').trim(),
      bookId: String(upstream.kv.BOOKID || '').trim(),
      count,
      confirmed: Number(String(upstream.kv.CONFIRMED || '0').replace(/\D/g, '')) || 0,
      dxccCount: Number(String(upstream.kv.DXCC_COUNT || '0').replace(/\D/g, '')) || 0,
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'QRZ Logbook relay error',
    });
  }
});

function shiftIsoYmd(ymd, deltaDays) {
  const m = String(ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + deltaDays * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

app.post('/logbook/fetch', express.json({ limit: '4kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const apiKey = readLogbookKey(req);
  if (!apiKey) {
    return res.status(400).json({ ok: false, error: 'Missing or invalid X-QRZ-Logbook-Key header' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const maxNum = Math.min(2000, Math.max(1, Number(body.max) || 250));
  const afterId = Math.max(0, Number(body.afterLogId) || 0);
  const wantNewest = body.newest === true && afterId === 0;
  const callFilter = String(body.call || '').trim().toUpperCase();
  const validCall = callFilter && CALLSIGN_RE.test(callFilter) ? callFilter : '';
  const startYmd = /^\d{4}-\d{2}-\d{2}$/.test(String(body.startDate || '').trim())
    ? String(body.startDate).trim()
    : '';
  const stopYmd = /^\d{4}-\d{2}-\d{2}$/.test(String(body.stopDate || '').trim())
    ? String(body.stopDate).trim()
    : startYmd;

  try {
    const fetchPage = async (pageMax, cursorId, extraOpt) => {
      const opts = [`MAX:${pageMax}`];
      if (cursorId > 0) opts.push(`AFTERLOGID:${cursorId}`);
      if (validCall) opts.push(`CALL:${validCall}`);
      if (extraOpt) opts.push(extraOpt);
      const upstream = await callQrzLogbookApi({
        KEY: apiKey,
        ACTION: 'FETCH',
        OPTION: opts.join(','),
      });
      const st = getQrzResultStatus(upstream.kv);
      const reasonText = formatQrzError(upstream.kv, upstream.status, '');
      const isEmptyAfterWatermark =
        st !== 'AUTH' &&
        (/no\s+(?:log\s+|matching\s+)?(?:records?|qs|entries|match)|not found|0\s+records|empty/i.test(reasonText) ||
          (st === 'OK' && !upstream.kv.ADIF));
      if (st !== 'OK' && !isEmptyAfterWatermark) {
        const fallback = st === 'AUTH'
          ? 'Invalid QRZ Logbook API key.'
          : `QRZ Logbook fetch failed (HTTP ${upstream.status}).`;
        return {
          ok: false,
          httpStatus: st === 'AUTH' ? 401 : 400,
          status: st || 'FAIL',
          error: reasonText || fallback,
        };
      }
      const pageRecords = upstream.kv.ADIF ? parseAdifRecords(upstream.kv.ADIF) : [];
      let pageMaxId = 0;
      for (const r of pageRecords) {
        const n = Number(String(r.logid || '').replace(/\D/g, ''));
        if (Number.isFinite(n) && n > pageMaxId) pageMaxId = n;
      }
      return { ok: true, records: pageRecords, maxLogId: pageMaxId };
    };

    const paginateQuery = async (extraOpt, pageLimit, timeBudgetMs) => {
      const pageSize = 250;
      const startedAt = Date.now();
      let cursorId = 0;
      let maxLogId = 0;
      let truncated = false;
      const all = [];
      const seenIds = new Set();

      for (let p = 0; p < pageLimit; p++) {
        if (p > 0 && Date.now() - startedAt > timeBudgetMs) {
          truncated = true;
          break;
        }
        const page = await fetchPage(pageSize, cursorId, extraOpt);
        if (!page.ok) {
          if (p === 0) return { ok: false, errorPage: page };
          break;
        }
        if (!page.records.length) break;
        let added = 0;
        for (const r of page.records) {
          const lid = String(r.logid || '').replace(/\D/g, '');
          if (lid && seenIds.has(lid)) continue;
          if (lid) seenIds.add(lid);
          all.push(r);
          added++;
        }
        if (page.maxLogId > maxLogId) maxLogId = page.maxLogId;
        if (page.records.length < pageSize || added === 0 || page.maxLogId === 0 || page.maxLogId < cursorId) {
          break;
        }
        // QRZ AFTERLOGID is inclusive, so advance by +1 to avoid re-fetching the last record
        cursorId = page.maxLogId + 1;
        if (p === pageLimit - 1) truncated = true;
      }

      all.sort((a, b) => {
        const ka = String(a.qso_date || '').replace(/\D/g, '') + String(a.time_on || '').replace(/\D/g, '').padStart(4, '0').slice(0, 6);
        const kb = String(b.qso_date || '').replace(/\D/g, '') + String(b.time_on || '').replace(/\D/g, '').padStart(4, '0').slice(0, 6);
        return ka.localeCompare(kb);
      });
      return { ok: true, all, maxLogId, truncated };
    };

    // Fast path: when event start/stop dates are supplied, query QRZ directly by date window (±1 day UTC padding)
    if (startYmd && stopYmd && afterId === 0) {
      const fromDate = shiftIsoYmd(startYmd, -1) || startYmd;
      const toDate = shiftIsoYmd(stopYmd, 1) || stopYmd;
      const dateCandidates = [
        `BETWEEN:${fromDate}+${toDate}`,
        `BETWEEN:${fromDate} ${toDate}`,
        `MODSINCE:${fromDate}`,
      ];
      let chosen = null;
      let lastAuthErr = null;
      for (const opt of dateCandidates) {
        const r = await paginateQuery(opt, 8, 6000);
        if (!r.ok) {
          if (r.errorPage.status === 'AUTH') {
            lastAuthErr = r.errorPage;
            break;
          }
          continue;
        }
        chosen = { ...r, opt };
        if (r.all.length > 0) break;
      }
      if (lastAuthErr) {
        return res.status(lastAuthErr.httpStatus).json({ ok: false, status: lastAuthErr.status, error: lastAuthErr.error });
      }
      if (chosen) {
        const records = chosen.all.length > maxNum ? chosen.all.slice(chosen.all.length - maxNum) : chosen.all;
        return res.json({
          ok: true,
          status: 'OK',
          count: records.length,
          totalFetched: chosen.all.length,
          maxLogId: chosen.maxLogId,
          dateFilter: `${fromDate} to ${toDate}`,
          truncated: chosen.truncated,
          records,
        });
      }
    }

    if (!wantNewest) {
      const page = await fetchPage(Math.min(500, maxNum), afterId, '');
      if (!page.ok) {
        return res.status(page.httpStatus).json({ ok: false, status: page.status, error: page.error });
      }
      return res.json({
        ok: true,
        status: 'OK',
        count: page.records.length,
        totalFetched: page.records.length,
        maxLogId: Math.max(afterId, page.maxLogId),
        truncated: false,
        records: page.records,
      });
    }

    const r = await paginateQuery('', 10, 6000);
    if (!r.ok) {
      return res.status(r.errorPage.httpStatus).json({ ok: false, status: r.errorPage.status, error: r.errorPage.error });
    }
    const records = r.all.length > maxNum ? r.all.slice(r.all.length - maxNum) : r.all;
    return res.json({
      ok: true,
      status: 'OK',
      count: records.length,
      totalFetched: r.all.length,
      maxLogId: r.maxLogId,
      truncated: r.truncated,
      records,
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'QRZ Logbook relay error',
    });
  }
});

app.post('/logbook/insert', express.json({ limit: '8kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const apiKey = readLogbookKey(req);
  if (!apiKey) {
    return res.status(400).json({ ok: false, error: 'Missing or invalid X-QRZ-Logbook-Key header' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const adif = buildAdifFromQso(body.qso);
  if (!adif) {
    return res.status(400).json({
      ok: false,
      error: 'Invalid QSO fields (call, qso_date YYYYMMDD, time_on HHMM, mode required).',
    });
  }
  try {
    const upstream = await callQrzLogbookApi({
      KEY: apiKey,
      ACTION: 'INSERT',
      ADIF: adif,
    });
    const st = getQrzResultStatus(upstream.kv);
    if (st !== 'OK') {
      return res.status(st === 'AUTH' ? 401 : 400).json({
        ok: false,
        status: st,
        error: formatQrzError(upstream.kv, upstream.status, `QRZ Logbook insert failed (HTTP ${upstream.status}).`),
      });
    }
    return res.json({
      ok: true,
      status: 'OK',
      logid: upstream.kv.LOGID || '',
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'QRZ Logbook relay error',
    });
  }
});

// --- Temporary 7-Day eQSL Card Issuer (ephemeral in-memory TTL store, zero API keys stored) ---
const EQSL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EQSL_MAX_QSOS = 2000;
const EQSL_MAX_IMAGE_BYTES = 450 * 1024;
const EQSL_DEFAULT_MAX_EVENTS = 5;
const EQSL_MAX_EVENTS_LIMIT = 50;
const eqslStore = new Map(); // ownerCall -> Map<eventId, { meta, qsosByCall, imgBuf, ncsImgBuf, prizes }>
const eqslPermStore = new Map(); // ownerCall -> { multiEvent, noExpiry, maxEvents, updatedAt }

function sanitizeEqslEventId(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!s || s.length > 40) return '';
  return s;
}

function normalizeEqslPerm(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const maxRaw = Math.floor(Number(obj.maxEvents));
  const maxEvents = Number.isFinite(maxRaw) && maxRaw >= 1
    ? Math.min(EQSL_MAX_EVENTS_LIMIT, maxRaw)
    : EQSL_DEFAULT_MAX_EVENTS;
  return {
    multiEvent: Boolean(obj.multiEvent),
    noExpiry: Boolean(obj.noExpiry),
    maxEvents,
    updatedAt: Number(obj.updatedAt) || 0,
  };
}

function isEqslMetaActive(meta, nowMs) {
  if (!meta || typeof meta !== 'object') return false;
  const exp = Number(meta.expiresAt) || 0;
  return exp <= 0 || nowMs < exp;
}

function getOwnerPermNode(owner) {
  if (!owner) return normalizeEqslPerm(null);
  return normalizeEqslPerm(eqslPermStore.get(owner));
}

function getOwnerEventsMap(owner) {
  let m = eqslStore.get(owner);
  if (!m) {
    m = new Map();
    eqslStore.set(owner, m);
  }
  return m;
}

function listOwnerActiveRecords(owner) {
  const m = eqslStore.get(owner);
  if (!m) return [];
  const now = Date.now();
  const active = [];
  for (const [id, rec] of m.entries()) {
    if (!rec || !isEqslMetaActive(rec.meta, now)) {
      m.delete(id);
      continue;
    }
    const normId = sanitizeEqslEventId(rec.meta.eventId) || id;
    rec.meta.eventId = normId;
    active.push(rec);
  }
  if (!m.size) eqslStore.delete(owner);
  active.sort((a, b) => (Number(b.meta.createdAt) || 0) - (Number(a.meta.createdAt) || 0));
  return active;
}

function resolveOwnerRecord(owner, requestedEventId) {
  const cleanId = sanitizeEqslEventId(requestedEventId);
  const active = listOwnerActiveRecords(owner);
  if (cleanId) {
    return active.find((r) => (r.meta.eventId || 'default') === cleanId) || null;
  }
  return active[0] || null;
}

function summarizeEqslEventsNode(recs) {
  return (recs || []).map((r) => {
    const m = r.meta || r;
    return {
      eventId: sanitizeEqslEventId(m.eventId) || 'default',
      eventName: m.eventName || '',
      eventCode: m.eventCode || '',
      startDate: m.startDate || '',
      stopDate: m.stopDate || '',
      createdAt: Number(m.createdAt) || 0,
      expiresAt: Number(m.expiresAt) || 0,
      noExpiry: Boolean(m.noExpiry || (Number(m.expiresAt) || 0) <= 0),
      qsoCount: Number(m.qsoCount) || 0,
      uniqueCallCount: Number(m.uniqueCallCount) || 0,
      prizesDrawn: Boolean(m.prizesDrawn),
    };
  });
}

function pruneEqslOwner(owner, requestedEventId) {
  return resolveOwnerRecord(owner, requestedEventId);
}

function stripEqslBaseCall(raw) {
  const parts = String(raw || '')
    .trim()
    .toUpperCase()
    .split('/')
    .map((p) => p.split('-')[0].trim())
    .filter(Boolean);
  if (!parts.length) return '';
  const nonGrid = parts.length > 1 ? parts.filter((p) => !/^[A-R]{2}[0-9]{2}([A-X]{2})?$/.test(p)) : parts;
  const pool = nonGrid.length ? nonGrid : parts;
  const best = pool.reduce((a, b) => (b.length > a.length ? b : a), '');
  return /^[A-Z0-9]{2,15}$/.test(best) ? best : '';
}

function normEqslPrefix(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function parseSeqNum(comment) {
  const m = String(comment || '').match(/#(\d{1,5})\b/);
  return m ? Number(m[1]) : 0;
}

function verifyImageMagicBytes(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return 'image/png';
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return 'image/webp';
  return null;
}

function decodeEqslDataUrl(dataUrl) {
  const raw = String(dataUrl || '').trim();
  const m = raw.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) {
    return { ok: false, status: 400, error: 'Upload a valid PNG, JPG, or WebP image (SVG/HTML are blocked).' };
  }
  const declaredMime = m[1].toLowerCase();
  const b64 = m[2];
  if (b64.length > Math.ceil(EQSL_MAX_IMAGE_BYTES * 1.45)) {
    return { ok: false, status: 413, error: 'Image exceeds the 450 KB limit. Please resize or compress it.' };
  }
  const buf = Buffer.from(b64, 'base64');
  if (!buf.length || buf.length > EQSL_MAX_IMAGE_BYTES) {
    return { ok: false, status: 413, error: 'Image exceeds the 450 KB limit.' };
  }
  const realMime = verifyImageMagicBytes(buf);
  if (!realMime || realMime !== declaredMime) {
    return { ok: false, status: 400, error: 'Uploaded file contents do not match a valid PNG, JPG, or WebP image.' };
  }
  return { ok: true, mime: realMime, buf };
}

const EQSL_URL_MAX_BYTES = 3 * 1024 * 1024; // 3 MB remote image cap
const EQSL_CARD_STYLES = new Set(['photo', 'globe', 'world']);
const EQSL_CARD_THEMES = new Set(['midnight', 'ocean', 'emerald', 'teal', 'classic', 'light']);
const EQSL_NCS_PHOTO_SHAPES = new Set(['none', 'rounded', 'circle']);
function sanitizeEqslFontScale(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.max(0.8, Math.min(1.4, n)) * 100) / 100;
}
function sanitizeEqslHexColor(v) {
  const s = String(v || '').trim();
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toUpperCase() : '';
}
const eqslImgFetchRl = new Map(); // owner -> { count, windowStart }

function checkEqslImgFetchLimit(owner) {
  const now = Date.now();
  const cur = eqslImgFetchRl.get(owner);
  if (!cur || now - cur.windowStart >= 60000) {
    eqslImgFetchRl.set(owner, { count: 1, windowStart: now });
    return true;
  }
  if (cur.count >= 10) return false;
  cur.count++;
  return true;
}

function isBlockedIpAddress(ip) {
  const raw = String(ip || '').trim().toLowerCase();
  if (!raw) return true;
  const kind = net.isIP(raw);
  if (kind === 4) {
    const parts = raw.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true; // unspecified, RFC1918, loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (kind === 6) {
    if (raw === '::' || raw === '::1') return true;
    if (raw.startsWith('::ffff:')) {
      return isBlockedIpAddress(raw.slice(7));
    }
    if (raw.startsWith('fc') || raw.startsWith('fd')) return true; // ULA
    if (raw.startsWith('fe8') || raw.startsWith('fe9') || raw.startsWith('fea') || raw.startsWith('feb')) return true; // link-local
    if (raw.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

async function validateSafeImageUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, status: 400, error: 'Enter a valid HTTPS image URL.' };
  }
  if (u.protocol !== 'https:') {
    return { ok: false, status: 400, error: 'Only HTTPS image URLs are allowed.' };
  }
  if (u.username || u.password) {
    return { ok: false, status: 400, error: 'Image URLs must not contain embedded credentials.' };
  }
  if (u.port && u.port !== '443') {
    return { ok: false, status: 400, error: 'Only standard HTTPS port (443) URLs are allowed.' };
  }
  const host = String(u.hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, status: 400, error: 'That hostname is not allowed.' };
  }
  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      return { ok: false, status: 400, error: 'Private or local network IP addresses are blocked.' };
    }
    return { ok: true, url: u.toString() };
  }
  let addrs = [];
  try {
    addrs = await dns.lookup(host, { all: true });
  } catch {
    return { ok: false, status: 400, error: 'Could not resolve the image hostname.' };
  }
  if (!addrs.length || addrs.some((a) => isBlockedIpAddress(a.address))) {
    return { ok: false, status: 400, error: 'That hostname resolves to a blocked private or local address.' };
  }
  return { ok: true, url: u.toString() };
}

async function safeFetchRasterImage(rawUrl) {
  let currentUrl = String(rawUrl || '').trim();
  for (let hop = 0; hop <= 3; hop++) {
    const check = await validateSafeImageUrl(currentUrl);
    if (!check.ok) return check;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    let res;
    try {
      res = await fetch(check.url, {
        method: 'GET',
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          Accept: 'image/webp,image/png,image/jpeg;q=0.9,*/*;q=0.1',
          'User-Agent': 'TalkMap-eQSL/1.0',
        },
      });
    } catch {
      clearTimeout(timer);
      return { ok: false, status: 502, error: 'Could not fetch image URL (timed out or unreachable).' };
    }
    clearTimeout(timer);

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc || hop === 3) {
        return { ok: false, status: 400, error: 'Image URL redirected too many times or had an invalid redirect.' };
      }
      try {
        currentUrl = new URL(loc, check.url).toString();
      } catch {
        return { ok: false, status: 400, error: 'Invalid redirect URL.' };
      }
      continue;
    }

    if (!res.ok) {
      return { ok: false, status: 502, error: `Remote server returned HTTP ${res.status} for that image.` };
    }

    const ct = String(res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!new Set(['image/jpeg', 'image/png', 'image/webp']).has(ct)) {
      return { ok: false, status: 415, error: 'URL must point directly to a PNG, JPG, or WebP image (SVG/HTML blocked).' };
    }
    const lenHdr = Number(res.headers.get('content-length') || 0);
    if (lenHdr > EQSL_URL_MAX_BYTES) {
      return { ok: false, status: 413, error: 'Remote image exceeds the 3 MB download limit.' };
    }

    const chunks = [];
    let total = 0;
    const reader = res.body && res.body.getReader ? res.body.getReader() : null;
    if (reader) {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > EQSL_URL_MAX_BYTES) {
            reader.cancel().catch(() => {});
            return { ok: false, status: 413, error: 'Remote image exceeds the 3 MB download limit.' };
          }
          chunks.push(Buffer.from(value));
        }
      } catch {
        return { ok: false, status: 502, error: 'Failed while downloading remote image.' };
      }
    } else {
      const ab = await res.arrayBuffer();
      if (ab.byteLength > EQSL_URL_MAX_BYTES) {
        return { ok: false, status: 413, error: 'Remote image exceeds the 3 MB download limit.' };
      }
      chunks.push(Buffer.from(ab));
    }

    const buf = Buffer.concat(chunks);
    const realMime = verifyImageMagicBytes(buf);
    if (!realMime) {
      return { ok: false, status: 415, error: 'Downloaded file is not a valid PNG, JPG, or WebP image.' };
    }
    return {
      ok: true,
      mime: realMime,
      buf,
      dataUrl: `data:${realMime};base64,${buf.toString('base64')}`,
    };
  }
  return { ok: false, status: 400, error: 'Could not load image URL.' };
}

function normalizeEqslGrid(raw) {
  const g = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!g) return '';
  if (/^[A-R]{2}[0-9]{2}([A-X]{2})?$/.test(g)) return g;
  if (g.length >= 6 && /^[A-R]{2}[0-9]{2}[A-X]{2}/.test(g)) return g.slice(0, 6);
  return '';
}

function eqslDedupKey(baseCall, band, mode, qsoDate, timeOn) {
  const b = String(band || '').trim().toLowerCase();
  const m = String(mode || '').trim().toUpperCase().split(':')[0];
  const hr = String(qsoDate || '').replace(/\D/g, '').slice(0, 8) + String(timeOn || '').replace(/\D/g, '').slice(0, 2);
  return `${baseCall}|${b}|${m}|${hr}`;
}

function qsoRichness(q) {
  return (
    (q.seq > 0 ? 10 : 0) +
    (q.name ? 3 : 0) +
    (q.freq ? 2 : 0) +
    (q.submode ? 2 : 0) +
    (q.gridsquare ? 2 : 0) +
    (q.comment ? Math.min(3, Math.floor(q.comment.length / 12)) : 0)
  );
}

function validateEqslDates(rawStart, rawStop, nowMs, allowNoExpiry) {
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const startStr = rawStart ? String(rawStart).trim() : todayUtc;
  if (!dateRe.test(startStr)) {
    return { ok: false, error: 'Start date must use YYYY-MM-DD format.' };
  }
  if (allowNoExpiry) {
    return { ok: true, startDate: startStr, stopDate: '', expiresAt: 0, noExpiry: true };
  }
  const defaultStop = new Date(Date.parse(`${startStr}T00:00:00Z`) + 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const stopStr = rawStop ? String(rawStop).trim() : defaultStop;
  if (!dateRe.test(stopStr)) {
    return { ok: false, error: 'Start and Stop dates must use YYYY-MM-DD format.' };
  }
  const startMs = Date.parse(`${startStr}T00:00:00Z`);
  const stopMs = Date.parse(`${stopStr}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(stopMs)) {
    return { ok: false, error: 'Invalid Start or Stop date.' };
  }
  if (stopMs < startMs) {
    return { ok: false, error: 'Stop date must be on or after Start date.' };
  }
  const inclusiveDays = Math.round((stopMs - startMs) / (24 * 60 * 60 * 1000)) + 1;
  if (inclusiveDays > 7) {
    return { ok: false, error: 'Event duration cannot exceed 7 days.' };
  }
  const stopEndMs = stopMs + (24 * 60 * 60 * 1000 - 1);
  if (stopEndMs <= nowMs) {
    return { ok: false, error: 'Stop date has already passed.' };
  }
  const expiresAt = Math.min(stopEndMs, nowMs + EQSL_TTL_MS);
  return { ok: true, startDate: startStr, stopDate: stopStr, expiresAt, noExpiry: false };
}

function flattenEqslQsosByCall(byCall) {
  const list = [];
  const obj = byCall && typeof byCall === 'object' ? byCall : {};
  for (const base of Object.keys(obj)) {
    const arr = Array.isArray(obj[base]) ? obj[base] : [];
    for (const q of arr) {
      if (q && typeof q === 'object') list.push(q);
    }
  }
  list.sort((a, b) => (String(a.qso_date || '') + String(a.time_on || '')).localeCompare(String(b.qso_date || '') + String(b.time_on || '')));
  return list;
}

function sanitizeEqslQsos(rawList, prefixNorm) {
  const map = new Map();
  let duplicatesSkipped = 0;
  const src = Array.isArray(rawList) ? rawList : [];
  for (const r of src) {
    if (!r || typeof r !== 'object') continue;
    const call = String(r.call || '').trim().toUpperCase().replace(/[^A-Z0-9/-]/g, '').slice(0, 18);
    const baseCall = stripEqslBaseCall(call);
    const comment = String(r.comment || '').replace(/[\r\n<>]+/g, ' ').trim().slice(0, 200);
    if (!baseCall || !comment || !normEqslPrefix(comment).startsWith(prefixNorm)) continue;
    const qsoDate = String(r.qso_date || '').replace(/\D/g, '').slice(0, 8);
    const timeOn = String(r.time_on || '').replace(/\D/g, '').slice(0, 6);
    if (qsoDate.length !== 8 || timeOn.length < 4) continue;
    const explicitSeq = Number(r.seq) > 0 ? Math.floor(Number(r.seq)) : parseSeqNum(comment);
    const rawTgDigits = String(r.tg ?? '').replace(/\D/g, '').slice(0, 7);
    const tgVal = (rawTgDigits && Number(rawTgDigits) > 0) ? String(Number(rawTgDigits)) : '';
    const item = {
      call,
      baseCall,
      seq: explicitSeq > 0 ? explicitSeq : 0,
      name: String(r.name || '').replace(/[\r\n<>]+/g, ' ').trim().slice(0, 60),
      qso_date: qsoDate,
      time_on: timeOn.slice(0, 4),
      band: String(r.band || '').trim().slice(0, 12),
      mode: String(r.mode || '').trim().toUpperCase().slice(0, 16),
      submode: String(r.submode || '').trim().toUpperCase().slice(0, 16),
      tg: tgVal,
      freq: String(r.freq || '').replace(/[^0-9.]/g, '').slice(0, 14),
      rst_sent: String(r.rst_sent || '59').trim().slice(0, 8),
      rst_rcvd: String(r.rst_rcvd || '59').trim().slice(0, 8),
      gridsquare: String(r.gridsquare || '').trim().toUpperCase().slice(0, 8),
      comment,
    };
    const key = eqslDedupKey(baseCall, item.band, item.mode, item.qso_date, item.time_on);
    if (map.has(key)) {
      duplicatesSkipped++;
      if (qsoRichness(item) > qsoRichness(map.get(key))) {
        map.set(key, item);
      }
      continue;
    }
    if (map.size >= EQSL_MAX_QSOS) break;
    map.set(key, item);
  }
  const clean = Array.from(map.values());
  clean.sort((a, b) => (a.qso_date + a.time_on).localeCompare(b.qso_date + b.time_on));
  let fallbackCounter = 1;
  const byCall = {};
  for (const q of clean) {
    const seqNum = q.seq > 0 ? q.seq : fallbackCounter;
    fallbackCounter = Math.max(fallbackCounter + 1, seqNum + 1);
    const entry = {
      call: q.call,
      seq: String(seqNum).padStart(3, '0'),
      name: q.name,
      qso_date: q.qso_date,
      time_on: q.time_on,
      band: q.band,
      mode: q.mode,
      submode: q.submode,
      ...(q.tg ? { tg: q.tg } : {}),
      freq: q.freq,
      rst_sent: q.rst_sent,
      rst_rcvd: q.rst_rcvd,
      gridsquare: q.gridsquare,
      comment: q.comment,
    };
    if (!byCall[q.baseCall]) byCall[q.baseCall] = [];
    byCall[q.baseCall].push(entry);
  }
  return {
    byCall,
    qsoCount: clean.length,
    uniqueCallCount: Object.keys(byCall).length,
    duplicatesSkipped,
  };
}

function runEqslPrizeDraw(qsosByCall, requestedCount) {
  const uniqueKeys = Object.keys(qsosByCall || {});
  if (!uniqueKeys.length) {
    return { ok: false, error: 'No eligible stations in this event.' };
  }
  const n = Math.floor(Number(requestedCount) || 0);
  if (n < 1 || n > uniqueKeys.length) {
    return {
      ok: false,
      error: `Choose between 1 and ${uniqueKeys.length} prize${uniqueKeys.length === 1 ? '' : 's'}.`,
    };
  }
  const pool = uniqueKeys.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  const picked = pool.slice(0, n);
  const winners = [];
  const byCall = {};
  for (let i = 0; i < picked.length; i++) {
    const base = picked[i];
    const serial = String(i + 1).padStart(3, '0');
    const firstQso = (qsosByCall[base] && qsosByCall[base][0]) || {};
    winners.push({
      serial,
      call: firstQso.call || base,
      baseCall: base,
      seq: firstQso.seq || '',
      qso_date: firstQso.qso_date || '',
      time_on: firstQso.time_on || '',
    });
    byCall[base] = serial;
  }
  return {
    ok: true,
    prizes: { total: n, drawnAt: Date.now(), winners, byCall },
  };
}

async function verifyEqslOwnerKey(apiKey) {
  const upstream = await callQrzLogbookApi({ KEY: apiKey, ACTION: 'STATUS' });
  const st = getQrzResultStatus(upstream.kv);
  const hasMeta = Boolean(
    upstream.kv.COUNT !== undefined ||
    upstream.kv.CONFIRM !== undefined ||
    upstream.kv.CONFIRMED !== undefined ||
    upstream.kv.DXCC_COUNT !== undefined ||
    upstream.kv.CALLSIGN ||
    upstream.kv.OWNER ||
    upstream.kv.BOOKID ||
    upstream.kv.BOOK_NAME
  );
  const isOk = st === 'OK' || (!st && upstream.status === 200 && hasMeta && !upstream.kv.REASON && !upstream.kv.ERROR);
  if (!isOk) {
    return {
      ok: false,
      status: st === 'AUTH' ? 401 : 400,
      error: formatQrzError(upstream.kv, upstream.status, 'QRZ Logbook key verification failed.'),
    };
  }
  const owner = stripEqslBaseCall(upstream.kv.CALLSIGN || upstream.kv.CALL || upstream.kv.OWNER || '');
  if (!owner) {
    return { ok: false, status: 400, error: 'Could not determine owner callsign from QRZ Logbook status.' };
  }
  return { ok: true, ownerCallsign: owner };
}

// --- Passwordless-First Callsign Verification (QRZ Email OTP + Persistent Passcode) ---
const EQSL_PBKDF2_ITERATIONS = 100000;
const EQSL_OTP_TTL_SEC = 600; // 10 minutes
const EQSL_OTP_COOLDOWN_SEC = 60; // 60 seconds between sends
const EQSL_OTP_DAILY_CAP = 5; // max 5 codes per 24h per callsign
const EQSL_OTP_MAX_ATTEMPTS = 5;
const EQSL_LOGIN_MAX_ATTEMPTS = 5;
const EQSL_LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const EQSL_SESSION_TTL_SEC = 86400; // 24 hours
const EQSL_PASSCODE_MIN_LEN = 6;
const EQSL_PASSCODE_MAX_LEN = 128;

// In-memory KV mirror for local Express dev server (matches Cloudflare KV TTL semantics)
const eqslAuthMap = new Map(); // key -> { val, expiresAt }
const eqslMemKv = {
  async get(key, type) {
    const entry = eqslAuthMap.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() >= entry.expiresAt) {
      eqslAuthMap.delete(key);
      return null;
    }
    if (type === 'json') {
      try {
        return JSON.parse(entry.val);
      } catch {
        return null;
      }
    }
    return entry.val;
  },
  async put(key, val, opts = {}) {
    const ttl = Number(opts && opts.expirationTtl) || 0;
    eqslAuthMap.set(key, {
      val: String(val),
      expiresAt: ttl > 0 ? Date.now() + ttl * 1000 : 0,
    });
  },
  async delete(key) {
    eqslAuthMap.delete(key);
  },
};

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex) {
  const clean = String(hex || '');
  if (clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) return new Uint8Array(0);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomHex(byteLen) {
  const buf = new Uint8Array(byteLen);
  globalThis.crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

function constantTimeEqualHex(a, b) {
  const sa = String(a || '').toLowerCase();
  const sb = String(b || '').toLowerCase();
  if (!sa || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

async function derivePbkdf2Hash(secret, saltHex, iterations = EQSL_PBKDF2_ITERATIONS) {
  const enc = new TextEncoder();
  const saltBytes = hexToBytes(saltHex);
  const keyMat = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(String(secret || '')),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    keyMat,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

function generateSixDigitOtp() {
  const arr = new Uint32Array(1);
  const limit = 4294000000;
  let num = 0;
  do {
    globalThis.crypto.getRandomValues(arr);
    num = arr[0];
  } while (num >= limit);
  return String(num % 1000000).padStart(6, '0');
}

function maskEmail(rawEmail) {
  const raw = String(rawEmail || '').trim();
  const at = raw.indexOf('@');
  if (at <= 0 || at === raw.length - 1) return '***';
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  const maskedLocal = `${local[0]}***`;
  const dot = domain.lastIndexOf('.');
  if (dot <= 0) {
    return `${maskedLocal}@${domain[0]}***`;
  }
  const host = domain.slice(0, dot);
  const tld = domain.slice(dot);
  return `${maskedLocal}@${host[0]}***${tld}`;
}

function readBearerToken(req) {
  const auth = String(req.headers.authorization || '').trim();
  if (!/^Bearer\s+/i.test(auth)) return '';
  const tok = auth.replace(/^Bearer\s+/i, '').trim();
  return /^[0-9a-f]{64}$/i.test(tok) ? tok.toLowerCase() : '';
}

async function sendVerificationEmail({ toEmail, callsign, code }) {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const fromEmail = String(process.env.EMAIL_FROM || '').trim();
  if (!apiKey || !fromEmail) {
    return {
      ok: false,
      status: 503,
      error: 'Email delivery is not configured on this server (set RESEND_API_KEY and EMAIL_FROM).',
    };
  }
  const subject = `TalkMap verification code for ${callsign}`;
  const text = [
    `Hello ${callsign},`,
    '',
    `Your TalkMap Event verification code is: ${code}`,
    '',
    'This code expires in 10 minutes. Enter it on TalkMap NCS Mode to verify your callsign and set your event passcode.',
    '',
    'If you did not request this code, you can safely ignore this email.',
  ].join('\n');

  let res;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject,
        text,
      }),
    });
  } catch {
    return { ok: false, status: 502, error: 'Could not reach the email delivery service.' };
  }
  if (!res.ok) {
    let reason = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      const rawMsg = String((errJson && (errJson.message || errJson.error || errJson.name)) || '').trim();
      if (rawMsg) {
        reason = rawMsg
          .replace(apiKey, '[redacted]')
          .replace(toEmail, '[recipient]')
          .replace(fromEmail, '[sender]')
          .replace(new RegExp(code, 'g'), '[code]')
          .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[email]')
          .slice(0, 180);
      }
    } catch {}
    return {
      ok: false,
      status: 502,
      error: `Email delivery failed (Resend ${res.status}): ${reason}`,
    };
  }
  return { ok: true };
}

async function createEqslSession(ownerCallsign, passVersion) {
  const token = randomHex(32);
  const now = Date.now();
  const expiresAt = now + EQSL_SESSION_TTL_SEC * 1000;
  await eqslMemKv.put(
    `eqsl:sess:${token}`,
    JSON.stringify({ ownerCallsign, passVersion, createdAt: now, expiresAt }),
    { expirationTtl: EQSL_SESSION_TTL_SEC }
  );
  return { token, expiresAt };
}

async function resolveEqslOwnerAuth(req) {
  const rawAuth = String(req.headers.authorization || '').trim();
  if (rawAuth) {
    const token = readBearerToken(req);
    if (!token) {
      return { ok: false, status: 401, error: 'Invalid session token. Please sign in again.' };
    }
    const sess = await eqslMemKv.get(`eqsl:sess:${token}`, 'json');
    if (!sess || !sess.ownerCallsign || (sess.expiresAt && Date.now() >= sess.expiresAt)) {
      await eqslMemKv.delete(`eqsl:sess:${token}`);
      return { ok: false, status: 401, error: 'Session expired. Please sign in again.' };
    }
    const authRec = await eqslMemKv.get(`eqsl:auth:${sess.ownerCallsign}`, 'json');
    if (!authRec || authRec.passVersion !== sess.passVersion) {
      await eqslMemKv.delete(`eqsl:sess:${token}`);
      return { ok: false, status: 401, error: 'Session is no longer valid because the passcode was reset. Please sign in again.' };
    }
    return { ok: true, ownerCallsign: sess.ownerCallsign, method: 'session', token };
  }

  const apiKey = readLogbookKey(req);
  if (apiKey) {
    const check = await verifyEqslOwnerKey(apiKey);
    if (!check.ok) return check;
    return { ok: true, ownerCallsign: check.ownerCallsign, method: 'qrz' };
  }

  return { ok: false, status: 401, error: 'Please sign in with your verified passcode or connect a QRZ Logbook key in Settings.' };
}

// POST /eqsl/auth/send-code (look up QRZ <email> internally, send 6-digit OTP via Resend)
app.post('/eqsl/auth/send-code', express.json({ limit: '4kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const callsign = stripEqslBaseCall(body.callsign);
  if (!callsign) {
    return res.status(400).json({ ok: false, error: 'Enter a valid amateur radio callsign.' });
  }
  if (!process.env.QRZ_USER || !process.env.QRZ_PASS) {
    return res.status(503).json({
      ok: false,
      error: 'QRZ XML lookup credentials are not configured on this server (set QRZ_USER and QRZ_PASS).',
    });
  }
  if (!String(process.env.RESEND_API_KEY || '').trim() || !String(process.env.EMAIL_FROM || '').trim()) {
    return res.status(503).json({
      ok: false,
      error: 'Email delivery is not configured on this server (set RESEND_API_KEY and EMAIL_FROM).',
    });
  }

  const now = Date.now();
  const rlKey = `eqsl:rl:otp:${callsign}`;
  const rl = (await eqslMemKv.get(rlKey, 'json')) || { count: 0, lastSentAt: 0, windowStart: now };
  if (rl.lastSentAt && now - rl.lastSentAt < EQSL_OTP_COOLDOWN_SEC * 1000) {
    const waitSec = Math.max(1, Math.ceil((EQSL_OTP_COOLDOWN_SEC * 1000 - (now - rl.lastSentAt)) / 1000));
    return res.status(429).json({
      ok: false,
      retryAfterSec: waitSec,
      error: `Please wait ${waitSec}s before requesting another code.`,
    });
  }
  const activeCount = now - (rl.windowStart || 0) < 86400000 ? (rl.count || 0) : 0;
  if (activeCount >= EQSL_OTP_DAILY_CAP) {
    return res.status(429).json({
      ok: false,
      error: 'Daily verification code limit reached (5 codes per 24 hours). Please try again later.',
    });
  }

  try {
    const qrzEmail = await lookupQrzEmailForCall(callsign);
    if (!qrzEmail.ok) {
      return res.status(qrzEmail.status || 404).json({ ok: false, error: qrzEmail.error });
    }
    const code = generateSixDigitOtp();
    const maskedEmail = maskEmail(qrzEmail.email);
    const sendRes = await sendVerificationEmail({ toEmail: qrzEmail.email, callsign, code });
    if (!sendRes.ok) {
      return res.status(sendRes.status || 502).json({ ok: false, error: sendRes.error });
    }

    const salt = randomHex(16);
    const hash = await derivePbkdf2Hash(code, salt, EQSL_PBKDF2_ITERATIONS);
    await eqslMemKv.put(
      `eqsl:otp:${callsign}`,
      JSON.stringify({ hash, salt, iterations: EQSL_PBKDF2_ITERATIONS, attempts: 0, sentAt: now, maskedEmail }),
      { expirationTtl: EQSL_OTP_TTL_SEC }
    );
    const windowStart = activeCount > 0 ? rl.windowStart : now;
    await eqslMemKv.put(
      rlKey,
      JSON.stringify({ count: activeCount + 1, lastSentAt: now, windowStart }),
      { expirationTtl: 86400 }
    );

    return res.json({
      ok: true,
      callsign,
      maskedEmail,
      cooldownSec: EQSL_OTP_COOLDOWN_SEC,
      expiresInSec: EQSL_OTP_TTL_SEC,
    });
  } catch {
    return res.status(502).json({ ok: false, error: 'Could not send verification code right now.' });
  }
});

// POST /eqsl/auth/verify-setup (verify 6-digit OTP, save persistent salted PBKDF2 passcode, return 24h session token)
app.post('/eqsl/auth/verify-setup', express.json({ limit: '4kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const callsign = stripEqslBaseCall(body.callsign);
  const code = String(body.code || '').replace(/\s+/g, '');
  const passcode = String(body.passcode || '');

  if (!callsign) {
    return res.status(400).json({ ok: false, error: 'Enter a valid amateur radio callsign.' });
  }
  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ ok: false, error: 'Enter the 6-digit verification code from your email.' });
  }
  if (passcode.length < EQSL_PASSCODE_MIN_LEN || passcode.length > EQSL_PASSCODE_MAX_LEN) {
    return res.status(400).json({
      ok: false,
      error: `Choose a passcode between ${EQSL_PASSCODE_MIN_LEN} and ${EQSL_PASSCODE_MAX_LEN} characters.`,
    });
  }

  const otpKey = `eqsl:otp:${callsign}`;
  const otpRec = await eqslMemKv.get(otpKey, 'json');
  if (!otpRec || !otpRec.hash || !otpRec.salt) {
    return res.status(400).json({ ok: false, error: 'Verification code expired or not found. Request a new code.' });
  }
  if ((otpRec.attempts || 0) >= EQSL_OTP_MAX_ATTEMPTS) {
    await eqslMemKv.delete(otpKey);
    return res.status(429).json({ ok: false, error: 'Too many invalid attempts. Request a new verification code.' });
  }

  const candidateHash = await derivePbkdf2Hash(code, otpRec.salt, otpRec.iterations || EQSL_PBKDF2_ITERATIONS);
  if (!constantTimeEqualHex(candidateHash, otpRec.hash)) {
    const nextAttempts = (otpRec.attempts || 0) + 1;
    if (nextAttempts >= EQSL_OTP_MAX_ATTEMPTS) {
      await eqslMemKv.delete(otpKey);
      return res.status(429).json({ ok: false, error: 'Too many invalid attempts. Request a new verification code.' });
    }
    const remSec = Math.max(60, Math.floor(((otpRec.sentAt || Date.now()) + EQSL_OTP_TTL_SEC * 1000 - Date.now()) / 1000));
    await eqslMemKv.put(otpKey, JSON.stringify({ ...otpRec, attempts: nextAttempts }), { expirationTtl: remSec });
    const left = EQSL_OTP_MAX_ATTEMPTS - nextAttempts;
    return res.status(401).json({
      ok: false,
      error: `Invalid verification code (${left} attempt${left === 1 ? '' : 's'} remaining).`,
    });
  }

  const authKey = `eqsl:auth:${callsign}`;
  const existingAuth = await eqslMemKv.get(authKey, 'json');
  const passVersion = ((existingAuth && Number(existingAuth.passVersion)) || 0) + 1;
  const passSalt = randomHex(16);
  const passHash = await derivePbkdf2Hash(passcode, passSalt, EQSL_PBKDF2_ITERATIONS);
  const now = Date.now();
  await eqslMemKv.put(
    authKey,
    JSON.stringify({
      callsign,
      salt: passSalt,
      hash: passHash,
      iterations: EQSL_PBKDF2_ITERATIONS,
      passVersion,
      verifiedAt: (existingAuth && existingAuth.verifiedAt) || now,
      updatedAt: now,
    })
  );
  await Promise.all([
    eqslMemKv.delete(otpKey),
    eqslMemKv.delete(`eqsl:rl:login:${callsign}`),
  ]);

  const session = await createEqslSession(callsign, passVersion);
  return res.json({
    ok: true,
    callsign,
    token: session.token,
    expiresAt: session.expiresAt,
    isReset: Boolean(existingAuth),
  });
});

// POST /eqsl/auth/login (returning operator sign-in with persistent passcode)
app.post('/eqsl/auth/login', express.json({ limit: '4kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const callsign = stripEqslBaseCall(body.callsign);
  const passcode = String(body.passcode || '');

  if (!callsign || !passcode || passcode.length > EQSL_PASSCODE_MAX_LEN) {
    return res.status(400).json({ ok: false, error: 'Enter your callsign and passcode.' });
  }

  const now = Date.now();
  const rlKey = `eqsl:rl:login:${callsign}`;
  const rl = (await eqslMemKv.get(rlKey, 'json')) || { failed: 0, lockedUntil: 0 };
  if (rl.lockedUntil && now < rl.lockedUntil) {
    const mins = Math.max(1, Math.ceil((rl.lockedUntil - now) / 60000));
    return res.status(429).json({
      ok: false,
      error: `Too many failed attempts. Try again in ${mins} min or reset your passcode via email code.`,
    });
  }

  const authRec = await eqslMemKv.get(`eqsl:auth:${callsign}`, 'json');
  if (!authRec || !authRec.hash || !authRec.salt) {
    return res.status(404).json({
      ok: false,
      error: `${callsign} has not been verified yet. Switch to "Verify Callsign" to receive a code at your QRZ email.`,
    });
  }

  const candidateHash = await derivePbkdf2Hash(passcode, authRec.salt, authRec.iterations || EQSL_PBKDF2_ITERATIONS);
  if (!constantTimeEqualHex(candidateHash, authRec.hash)) {
    const nextFailed = (now < (rl.lockedUntil || 0) ? 0 : (rl.failed || 0)) + 1;
    if (nextFailed >= EQSL_LOGIN_MAX_ATTEMPTS) {
      await eqslMemKv.put(
        rlKey,
        JSON.stringify({ failed: nextFailed, lockedUntil: now + EQSL_LOGIN_LOCKOUT_MS }),
        { expirationTtl: Math.ceil(EQSL_LOGIN_LOCKOUT_MS / 1000) }
      );
      return res.status(429).json({
        ok: false,
        error: 'Too many failed attempts. Account locked for 15 minutes — or reset your passcode via email code.',
      });
    }
    await eqslMemKv.put(
      rlKey,
      JSON.stringify({ failed: nextFailed, lockedUntil: 0 }),
      { expirationTtl: Math.ceil(EQSL_LOGIN_LOCKOUT_MS / 1000) }
    );
    const left = EQSL_LOGIN_MAX_ATTEMPTS - nextFailed;
    return res.status(401).json({
      ok: false,
      error: `Incorrect passcode (${left} attempt${left === 1 ? '' : 's'} remaining before temporary lockout).`,
    });
  }

  await eqslMemKv.delete(rlKey);
  const session = await createEqslSession(callsign, authRec.passVersion || 1);
  return res.json({
    ok: true,
    callsign,
    token: session.token,
    expiresAt: session.expiresAt,
  });
});

// POST /eqsl/auth/logout (invalidate session token immediately)
app.post('/eqsl/auth/logout', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const token = readBearerToken(req);
  if (token) await eqslMemKv.delete(`eqsl:sess:${token}`);
  return res.json({ ok: true });
});

// Short redirect: /event/:call[/:eventId] -> /qsl/?event=:call[&id=:eventId]
app.get(['/event/:call', '/event/:call/:eventId'], (req, res) => {
  const target = stripEqslBaseCall(req.params.call);
  if (!target) return res.status(400).send('Invalid callsign');
  const evId = sanitizeEqslEventId(req.params.eventId || '');
  const qs = evId && evId !== 'default'
    ? `?event=${encodeURIComponent(target)}&id=${encodeURIComponent(evId)}`
    : `?event=${encodeURIComponent(target)}`;
  return res.redirect(302, `/qsl/${qs}`);
});

// Redirect: /qsl/:call[/:eventId] -> /qsl/?event=:call[&id=:eventId]
app.get(['/qsl/:call', '/qsl/:call/:eventId'], (req, res, next) => {
  const rawCall = String(req.params.call || '').trim();
  if (!rawCall || rawCall.toLowerCase() === 'index.html' || rawCall.includes('.')) {
    return next();
  }
  const target = stripEqslBaseCall(rawCall);
  if (!target) return res.redirect(302, '/qsl/');
  const evId = sanitizeEqslEventId(req.params.eventId || '');
  const qs = evId && evId !== 'default'
    ? `?event=${encodeURIComponent(target)}&id=${encodeURIComponent(evId)}`
    : `?event=${encodeURIComponent(target)}`;
  return res.redirect(302, `/qsl/${qs}`);
});

// Redirect: /ncs and /ncs/ -> /ncs.html
app.get(['/ncs', '/ncs/'], (req, res) => {
  const qIdx = req.originalUrl.indexOf('?');
  const qs = qIdx >= 0 ? req.originalUrl.slice(qIdx) : '';
  return res.redirect(302, `/ncs.html${qs}`);
});

// Public event metadata
app.get('/eqsl/event/:call', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const owner = stripEqslBaseCall(req.params.call);
  const reqId = sanitizeEqslEventId(req.query.id || '');
  const perm = owner ? getOwnerPermNode(owner) : normalizeEqslPerm(null);
  const activeRecs = owner ? listOwnerActiveRecords(owner) : [];
  const rec = reqId
    ? (activeRecs.find((r) => (r.meta.eventId || 'default') === reqId) || null)
    : (activeRecs[0] || null);
  if (!rec) {
    return res.status(404).json({
      ok: false,
      active: false,
      perm,
      events: summarizeEqslEventsNode(activeRecs),
      error: `No active eQSL event for ${owner || 'this callsign'} right now.`,
    });
  }
  return res.json({
    ok: true,
    active: true,
    event: rec.meta,
    events: summarizeEqslEventsNode(activeRecs),
    multiEvent: activeRecs.length > 1 || perm.multiEvent,
    perm,
  });
});

// Public verified raster image
app.get('/eqsl/image/:call', (req, res) => {
  const owner = stripEqslBaseCall(req.params.call);
  const rec = owner ? pruneEqslOwner(owner, req.query.id || '') : null;
  if (!rec || !rec.imgBuf) return res.status(404).send('Event not found or expired');
  const mime = verifyImageMagicBytes(rec.imgBuf);
  if (!mime) return res.status(415).send('Invalid stored image');
  res.setHeader('Content-Type', mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.send(rec.imgBuf);
});

// Public verified NCS portrait image (rounded square or circle badge)
app.get('/eqsl/ncs-photo/:call', (req, res) => {
  const owner = stripEqslBaseCall(req.params.call);
  const rec = owner ? pruneEqslOwner(owner, req.query.id || '') : null;
  if (!rec || !rec.ncsImgBuf) return res.status(404).send('NCS photo not found');
  const mime = verifyImageMagicBytes(rec.ncsImgBuf);
  if (!mime) return res.status(415).send('Invalid stored image');
  res.setHeader('Content-Type', mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=300');
  return res.send(rec.ncsImgBuf);
});

// Public (scoped strictly to logged callers of active events with allowCallerPhoto enabled)
app.get('/eqsl/caller-qrz-photo', async (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  try {
    const owner = stripEqslBaseCall(req.query.owner || '');
    const caller = stripEqslBaseCall(req.query.call || '');
    if (!owner || !caller) return res.status(400).json({ ok: false, error: 'Valid owner and caller callsigns are required.' });
    const rec = pruneEqslOwner(owner, req.query.id || '');
    if (!rec) return res.status(404).json({ ok: false, error: 'Event not found or expired.' });
    if (!rec.meta.allowCallerPhoto) {
      return res.status(403).json({ ok: false, error: 'Caller QRZ photos are not enabled for this event.' });
    }
    const matches = Array.isArray(rec.qsosByCall[caller]) ? rec.qsosByCall[caller] : [];
    if (!matches.length) {
      return res.status(404).json({ ok: false, error: 'Callsign not found in this event log.' });
    }
    if (!checkEqslImgFetchLimit(`caller:${req.ip || 'ip'}`)) {
      return res.status(429).json({ ok: false, error: 'Too many requests. Please wait a moment and try again.' });
    }
    if (!process.env.QRZ_USER || !process.env.QRZ_PASS) {
      return res.status(503).json({ ok: false, error: 'QRZ photo lookup is not configured on this server.' });
    }
    const profile = await fetchQrzProfile(caller);
    if (profile.status !== 200 || !profile.payload || !profile.payload.image) {
      return res.status(404).json({ ok: false, error: `No profile photo found on QRZ.com for ${caller}.` });
    }
    const imgUrl = String(profile.payload.image).replace(/^http:\/\//i, 'https://');
    const fetched = await safeFetchRasterImage(imgUrl);
    if (!fetched.ok) {
      return res.status(fetched.status || 502).json({ ok: false, error: fetched.error || 'Could not download QRZ photo.' });
    }
    res.setHeader('Content-Type', fetched.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(fetched.buf);
  } catch {
    return res.status(502).json({ ok: false, error: 'Could not load caller QRZ photo.' });
  }
});

// Owner-authenticated: safely fetch a remote HTTPS image URL into a verified data URL for the 16:10 cropper
app.post('/eqsl/fetch-image', express.json({ limit: '4kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const check = await resolveEqslOwnerAuth(req);
    if (!check.ok) return res.status(check.status || 401).json({ ok: false, error: check.error });
    if (!checkEqslImgFetchLimit(check.ownerCallsign)) {
      return res.status(429).json({ ok: false, error: 'Too many image fetches. Please wait a minute and try again.' });
    }
    const rawUrl = String((req.body && req.body.url) || '').trim();
    const fetched = await safeFetchRasterImage(rawUrl);
    if (!fetched.ok) return res.status(fetched.status || 400).json({ ok: false, error: fetched.error });
    return res.json({ ok: true, mime: fetched.mime, dataUrl: fetched.dataUrl });
  } catch {
    return res.status(502).json({ ok: false, error: 'Could not load remote image.' });
  }
});

// Owner-authenticated: load authenticated host's own QRZ.com portrait safely as a verified data URL
app.get('/eqsl/host-qrz-photo', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const check = await resolveEqslOwnerAuth(req);
    if (!check.ok) return res.status(check.status || 401).json({ ok: false, error: check.error });
    if (!process.env.QRZ_USER || !process.env.QRZ_PASS) {
      return res.status(503).json({ ok: false, error: 'QRZ XML lookup credentials are not configured on this server.' });
    }
    const profile = await fetchQrzProfile(check.ownerCallsign);
    if (profile.status !== 200 || !profile.payload || !profile.payload.image) {
      return res.status(404).json({ ok: false, error: `No profile photo found on QRZ.com for ${check.ownerCallsign}.` });
    }
    const imgUrl = String(profile.payload.image).replace(/^http:\/\//i, 'https://');
    const fetched = await safeFetchRasterImage(imgUrl);
    if (!fetched.ok) {
      return res.status(fetched.status || 502).json({ ok: false, error: fetched.error || 'Could not download QRZ photo.' });
    }
    return res.json({
      ok: true,
      mime: fetched.mime,
      dataUrl: fetched.dataUrl,
      grid: profile.payload.grid || '',
    });
  } catch {
    return res.status(502).json({ ok: false, error: 'Could not load QRZ profile photo.' });
  }
});

// Public single-station lookup (returns ALL matching event cards when id is omitted)
app.get('/eqsl/lookup', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const owner = stripEqslBaseCall(req.query.owner || '');
  const caller = stripEqslBaseCall(req.query.call || '');
  const reqId = sanitizeEqslEventId(req.query.id || '');
  if (!owner || !caller) {
    return res.status(400).json({ ok: false, error: 'Valid owner and caller callsigns are required.' });
  }
  const activeRecs = listOwnerActiveRecords(owner);
  const targets = reqId
    ? activeRecs.filter((r) => (r.meta.eventId || 'default') === reqId)
    : activeRecs;
  if (!targets.length) {
    return res.status(404).json({ ok: false, active: false, error: `No active eQSL event for ${owner} right now.` });
  }
  const results = [];
  for (const rec of targets) {
    const matches = Array.isArray(rec.qsosByCall[caller]) ? rec.qsosByCall[caller] : [];
    if (!matches.length) continue;
    let prize = null;
    if (rec.meta.prizesDrawn && rec.prizes && rec.prizes.byCall && rec.prizes.byCall[caller]) {
      prize = { serial: rec.prizes.byCall[caller], total: rec.prizes.total };
    }
    results.push({ eventId: rec.meta.eventId || 'default', event: rec.meta, matches, prize });
  }
  const first = results[0] || null;
  return res.json({
    ok: true,
    active: true,
    call: caller,
    event: first ? first.event : targets[0].meta,
    matches: first ? first.matches : [],
    prize: first ? first.prize : null,
    results,
    activeEventCount: activeRecs.length,
  });
});

// Owner-authenticated: download all uploaded QSOs for the active event
app.get('/eqsl/logs/:call', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const check = await resolveEqslOwnerAuth(req);
    if (!check.ok) return res.status(check.status || 401).json({ ok: false, error: check.error });
    const reqOwner = stripEqslBaseCall(req.params.call);
    if (reqOwner !== check.ownerCallsign) {
      return res.status(403).json({ ok: false, error: 'Your credentials do not match this event owner.' });
    }
    const reqId = sanitizeEqslEventId(req.query.eventId || req.query.id || '');
    const rec = pruneEqslOwner(check.ownerCallsign, reqId);
    if (!rec) return res.status(404).json({ ok: false, error: 'No active event found.' });
    const qsos = flattenEqslQsosByCall(rec.qsosByCall);
    return res.json({ ok: true, event: rec.meta, qsos });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'eQSL relay error' });
  }
});

// Owner-authenticated: view full locked winner list
app.get('/eqsl/winners/:call', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const check = await resolveEqslOwnerAuth(req);
    if (!check.ok) return res.status(check.status || 401).json({ ok: false, error: check.error });
    const reqOwner = stripEqslBaseCall(req.params.call);
    if (reqOwner !== check.ownerCallsign) {
      return res.status(403).json({ ok: false, error: 'Your credentials do not match this event owner.' });
    }
    const reqId = sanitizeEqslEventId(req.query.eventId || req.query.id || '');
    const rec = pruneEqslOwner(check.ownerCallsign, reqId);
    if (!rec) return res.status(404).json({ ok: false, error: 'No active event found.' });
    return res.json({
      ok: true,
      eventId: rec.meta.eventId || 'default',
      eventCode: rec.meta.eventCode,
      eventName: rec.meta.eventName,
      prizes: rec.prizes || null,
    });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'eQSL relay error' });
  }
});

// Owner-authenticated: clear event immediately
app.delete('/eqsl/event/:call', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const check = await resolveEqslOwnerAuth(req);
    if (!check.ok) return res.status(check.status || 401).json({ ok: false, error: check.error });
    const reqOwner = stripEqslBaseCall(req.params.call);
    if (reqOwner !== check.ownerCallsign) {
      return res.status(403).json({ ok: false, error: 'Your credentials do not match this event owner.' });
    }
    const owner = check.ownerCallsign;
    const reqId = sanitizeEqslEventId(req.query.eventId || req.query.id || '');
    const activeRecs = listOwnerActiveRecords(owner);
    const target = reqId
      ? activeRecs.find((r) => (r.meta.eventId || 'default') === reqId)
      : activeRecs[0];
    const evId = target ? (target.meta.eventId || 'default') : (reqId || 'default');
    const map = eqslStore.get(owner);
    if (map) {
      map.delete(evId);
      if (!map.size) eqslStore.delete(owner);
    }
    const remaining = listOwnerActiveRecords(owner);
    return res.json({
      ok: true,
      cleared: true,
      clearedEventId: evId,
      ownerCallsign: owner,
      events: summarizeEqslEventsNode(remaining),
    });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'eQSL relay error' });
  }
});

// Owner-authenticated: create event (0 QSOs allowed) OR merge new QSOs into active event
app.post('/eqsl/publish', express.json({ limit: '1500kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const check = await resolveEqslOwnerAuth(req);
    if (!check.ok) return res.status(check.status || 401).json({ ok: false, error: check.error });
    const owner = check.ownerCallsign;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const perm = getOwnerPermNode(owner);
    const activeRecs = listOwnerActiveRecords(owner);
    const createNew = Boolean(body.createNew);
    const reqId = sanitizeEqslEventId(body.eventId || '');
    const existing = createNew
      ? null
      : (reqId
        ? (activeRecs.find((r) => (r.meta.eventId || 'default') === reqId) || null)
        : (activeRecs[0] || null));
    const now = Date.now();

    if (!existing) {
      if (activeRecs.length > 0) {
        if (!perm.multiEvent) {
          return res.status(409).json({
            ok: false,
            error: `You already have an active event ("${activeRecs[0].meta.eventName}"). Clear it manually or wait for its expiry before starting a new event.`,
          });
        }
        if (activeRecs.length >= perm.maxEvents) {
          return res.status(409).json({
            ok: false,
            error: `You have reached your maximum of ${perm.maxEvents} concurrent active events. Close one to create another.`,
          });
        }
      }
      const eventName = String(body.eventName || '').replace(/[\r\n<>]+/g, ' ').trim().slice(0, 80);
      const commentPrefix = String(body.commentPrefix || eventName).replace(/[\r\n<>]+/g, ' ').trim().slice(0, 80);
      const description = String(body.description || '').replace(/[\r\n<>]+/g, ' ').trim().slice(0, 240);
      const pNorm = normEqslPrefix(commentPrefix);
      if (!eventName || !pNorm) {
        return res.status(400).json({ ok: false, error: 'Event name is required.' });
      }
      const allowNoExpiry = Boolean(perm.noExpiry && body.noExpiry);
      const dateCheck = validateEqslDates(body.startDate, body.stopDate, now, allowNoExpiry);
      if (!dateCheck.ok) {
        return res.status(400).json({ ok: false, error: dateCheck.error });
      }
      const cardStyle = EQSL_CARD_STYLES.has(String(body.cardStyle || '').toLowerCase())
        ? String(body.cardStyle).toLowerCase()
        : 'photo';
      const cardTheme = EQSL_CARD_THEMES.has(String(body.cardTheme || '').toLowerCase())
        ? String(body.cardTheme).toLowerCase()
        : 'midnight';
      const cardFontScale = sanitizeEqslFontScale(body.cardFontScale);
      const cardFontColor = sanitizeEqslHexColor(body.cardFontColor);
      const cardAccentColor = sanitizeEqslHexColor(body.cardAccentColor);
      const hostGrid = normalizeEqslGrid(body.hostGrid);
      const allowCallerDesign = Boolean(body.allowCallerDesign);
      const rawCallerShape = String(body.callerPhotoShape || '').toLowerCase();
      const allowCallerPhoto = body.callerPhotoShape !== undefined
        ? (rawCallerShape === 'rounded' || rawCallerShape === 'circle')
        : (body.allowCallerPhoto !== undefined ? Boolean(body.allowCallerPhoto) : true);
      const callerPhotoShape = !allowCallerPhoto
        ? 'none'
        : ((rawCallerShape === 'rounded' || rawCallerShape === 'circle') ? rawCallerShape : 'circle');
      if ((cardStyle === 'globe' || cardStyle === 'world' || allowCallerDesign) && !hostGrid) {
        return res.status(400).json({ ok: false, error: 'Enter a valid 4- or 6-character Maidenhead grid locator (e.g. LL75NB) for Globe/World Map or caller design selection.' });
      }
      const ncsPhotoShape = EQSL_NCS_PHOTO_SHAPES.has(String(body.ncsPhotoShape || '').toLowerCase())
        ? String(body.ncsPhotoShape).toLowerCase()
        : 'none';

      let parsedImg = { ok: true, mime: '', buf: null };
      if (cardStyle === 'photo') {
        parsedImg = decodeEqslDataUrl(body.imageDataUrl);
        if (!parsedImg.ok) {
          return res.status(parsedImg.status || 400).json({ ok: false, error: parsedImg.error });
        }
      }

      let ncsImgBuf = null;
      let ncsPhotoMime = '';
      if (ncsPhotoShape !== 'none' && body.ncsPhotoDataUrl) {
        const parsedNcs = decodeEqslDataUrl(body.ncsPhotoDataUrl);
        if (!parsedNcs.ok) {
          return res.status(parsedNcs.status || 400).json({ ok: false, error: parsedNcs.error });
        }
        ncsImgBuf = parsedNcs.buf;
        ncsPhotoMime = parsedNcs.mime;
      }

      const hasDefault = activeRecs.some((r) => (r.meta.eventId || 'default') === 'default');
      const eventId = !hasDefault ? 'default' : `ev-${now.toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
      const codeSuffix = eventId === 'default' ? '' : `-${eventId.slice(-4).toUpperCase()}`;
      const sanitized = sanitizeEqslQsos(body.qsos || [], pNorm);
      const utcDateStr = new Date(now).toISOString().slice(0, 10).replace(/-/g, '');
      const meta = {
        eventId,
        ownerCallsign: owner,
        eventCode: `${owner}-${utcDateStr}${codeSuffix}`,
        eventName,
        description,
        startDate: dateCheck.startDate,
        stopDate: dateCheck.stopDate,
        noExpiry: Boolean(dateCheck.noExpiry),
        commentPrefix,
        createdAt: now,
        expiresAt: dateCheck.expiresAt,
        qsoCount: sanitized.qsoCount,
        uniqueCallCount: sanitized.uniqueCallCount,
        cardStyle,
        cardTheme,
        cardFontScale,
        cardFontColor,
        cardAccentColor,
        hostGrid,
        hasImage: Boolean(parsedImg.buf),
        allowCallerDesign,
        allowCallerPhoto,
        callerPhotoShape,
        ncsPhotoShape: ncsImgBuf ? ncsPhotoShape : 'none',
        hasNcsPhoto: Boolean(ncsImgBuf),
        ncsPhotoMime,
        imageMime: parsedImg.mime,
        prizeTotal: 0,
        prizesDrawn: false,
        prizesDrawnAt: 0,
      };
      getOwnerEventsMap(owner).set(eventId, {
        meta,
        qsosByCall: sanitized.byCall,
        imgBuf: parsedImg.buf,
        ncsImgBuf,
        prizes: null,
      });
      const nextActive = listOwnerActiveRecords(owner);
      return res.json({
        ok: true,
        refreshed: false,
        addedCount: sanitized.qsoCount,
        duplicateCount: sanitized.duplicatesSkipped,
        event: meta,
        events: summarizeEqslEventsNode(nextActive),
        perm,
      });
    }

    // Active event exists: merge new QSOs (deduped by call+band+mode+UTC hour)
    const evId = existing.meta.eventId || 'default';
    if (existing.meta.prizesDrawn) {
      return res.status(409).json({
        ok: false,
        error: 'Door Prize draw is already locked for this event. Clear the event manually to start a fresh one.',
      });
    }
    const reqName = body.eventName ? normEqslPrefix(body.commentPrefix || body.eventName) : normEqslPrefix(existing.meta.commentPrefix);
    const activePrefixNorm = normEqslPrefix(existing.meta.commentPrefix);
    if (reqName !== activePrefixNorm) {
      return res.status(409).json({
        ok: false,
        error: `You already have an active event ("${existing.meta.eventName}"). Clear it manually or wait for its expiry before starting a new event.`,
      });
    }
    const existingFlat = flattenEqslQsosByCall(existing.qsosByCall);
    const incomingList = Array.isArray(body.qsos) ? body.qsos : [];
    const mergedRaw = body.replaceAll ? incomingList : existingFlat.concat(incomingList);
    const sanitized = sanitizeEqslQsos(mergedRaw, activePrefixNorm);
    const addedCount = Math.max(0, sanitized.qsoCount - existingFlat.length);
    const meta = {
      ...existing.meta,
      eventId: evId,
      qsoCount: sanitized.qsoCount,
      uniqueCallCount: sanitized.uniqueCallCount,
    };
    getOwnerEventsMap(owner).set(evId, {
      meta,
      qsosByCall: sanitized.byCall,
      imgBuf: existing.imgBuf,
      ncsImgBuf: existing.ncsImgBuf || null,
      prizes: existing.prizes,
    });
    const nextActive = listOwnerActiveRecords(owner);
    return res.json({
      ok: true,
      refreshed: true,
      addedCount,
      duplicateCount: sanitized.duplicatesSkipped,
      event: meta,
      events: summarizeEqslEventsNode(nextActive),
      perm,
    });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'eQSL relay error' });
  }
});

// Owner-authenticated: update card design, theme, grid, photo, NCS badge & caller options while event is live
app.post('/eqsl/update-design', express.json({ limit: '1500kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const check = await resolveEqslOwnerAuth(req);
    if (!check.ok) return res.status(check.status || 401).json({ ok: false, error: check.error });
    const owner = check.ownerCallsign;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const existing = pruneEqslOwner(owner, body.eventId || '');
    if (!existing) {
      return res.status(404).json({ ok: false, error: 'No active event found to update.' });
    }
    const evId = existing.meta.eventId || 'default';
    const cardStyle = EQSL_CARD_STYLES.has(String(body.cardStyle || '').toLowerCase())
      ? String(body.cardStyle).toLowerCase()
      : (existing.meta.cardStyle || 'photo');
    const cardTheme = EQSL_CARD_THEMES.has(String(body.cardTheme || '').toLowerCase())
      ? String(body.cardTheme).toLowerCase()
      : (existing.meta.cardTheme || 'midnight');
    const cardFontScale = body.cardFontScale !== undefined
      ? sanitizeEqslFontScale(body.cardFontScale)
      : sanitizeEqslFontScale(existing.meta.cardFontScale);
    const cardFontColor = body.cardFontColor !== undefined
      ? sanitizeEqslHexColor(body.cardFontColor)
      : sanitizeEqslHexColor(existing.meta.cardFontColor);
    const cardAccentColor = body.cardAccentColor !== undefined
      ? sanitizeEqslHexColor(body.cardAccentColor)
      : sanitizeEqslHexColor(existing.meta.cardAccentColor);
    const hostGrid = body.hostGrid !== undefined
      ? normalizeEqslGrid(body.hostGrid)
      : normalizeEqslGrid(existing.meta.hostGrid);
    const allowCallerDesign = body.allowCallerDesign !== undefined
      ? Boolean(body.allowCallerDesign)
      : Boolean(existing.meta.allowCallerDesign);
    const rawCallerShape = String(body.callerPhotoShape || '').toLowerCase();
    const allowCallerPhoto = body.callerPhotoShape !== undefined
      ? (rawCallerShape === 'rounded' || rawCallerShape === 'circle')
      : (body.allowCallerPhoto !== undefined
        ? Boolean(body.allowCallerPhoto)
        : Boolean(existing.meta.allowCallerPhoto));
    const existingCallerShape = (existing.meta.callerPhotoShape === 'rounded' || existing.meta.callerPhotoShape === 'circle')
      ? existing.meta.callerPhotoShape
      : 'circle';
    const callerPhotoShape = !allowCallerPhoto
      ? 'none'
      : ((rawCallerShape === 'rounded' || rawCallerShape === 'circle') ? rawCallerShape : existingCallerShape);
    if ((cardStyle === 'globe' || cardStyle === 'world' || allowCallerDesign) && !hostGrid) {
      return res.status(400).json({ ok: false, error: 'Enter a valid 4- or 6-character Maidenhead grid locator (e.g. LL75NB) for Globe/World Map or caller design selection.' });
    }

    let nextImgBuf = existing.imgBuf || null;
    let nextImgMime = existing.meta.imageMime || '';
    if (body.imageDataUrl) {
      const parsedImg = decodeEqslDataUrl(body.imageDataUrl);
      if (!parsedImg.ok) {
        return res.status(parsedImg.status || 400).json({ ok: false, error: parsedImg.error });
      }
      nextImgBuf = parsedImg.buf;
      nextImgMime = parsedImg.mime;
    }
    if (cardStyle === 'photo' && !nextImgBuf) {
      return res.status(400).json({ ok: false, error: 'Upload or load a background photo before switching to Photo card design.' });
    }

    const reqShape = EQSL_NCS_PHOTO_SHAPES.has(String(body.ncsPhotoShape || '').toLowerCase())
      ? String(body.ncsPhotoShape).toLowerCase()
      : (existing.meta.ncsPhotoShape || 'none');
    let nextNcsBuf = existing.ncsImgBuf || null;
    let nextNcsMime = existing.meta.ncsPhotoMime || '';
    if (reqShape !== 'none' && body.ncsPhotoDataUrl) {
      const parsedNcs = decodeEqslDataUrl(body.ncsPhotoDataUrl);
      if (!parsedNcs.ok) {
        return res.status(parsedNcs.status || 400).json({ ok: false, error: parsedNcs.error });
      }
      nextNcsBuf = parsedNcs.buf;
      nextNcsMime = parsedNcs.mime;
    }
    const finalNcsShape = (reqShape !== 'none' && nextNcsBuf) ? reqShape : 'none';

    const meta = {
      ...existing.meta,
      cardStyle,
      cardTheme,
      cardFontScale,
      cardFontColor,
      cardAccentColor,
      hostGrid,
      hasImage: Boolean(nextImgBuf),
      imageMime: nextImgMime,
      allowCallerDesign,
      allowCallerPhoto,
      callerPhotoShape,
      ncsPhotoShape: finalNcsShape,
      hasNcsPhoto: Boolean(finalNcsShape !== 'none' && nextNcsBuf),
      ncsPhotoMime: nextNcsBuf ? nextNcsMime : '',
    };
    getOwnerEventsMap(owner).set(evId, {
      ...existing,
      meta: { ...meta, eventId: evId },
      imgBuf: nextImgBuf,
      ncsImgBuf: nextNcsBuf,
    });
    return res.json({ ok: true, event: { ...meta, eventId: evId } });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Could not update event design.' });
  }
});

// Owner-authenticated: one-time locked CSPRNG Door Prize draw (001 to n)
app.post('/eqsl/draw', express.json({ limit: '4kb' }), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const check = await resolveEqslOwnerAuth(req);
    if (!check.ok) return res.status(check.status || 401).json({ ok: false, error: check.error });
    const owner = check.ownerCallsign;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rec = pruneEqslOwner(owner, body.eventId || '');
    if (!rec) return res.status(404).json({ ok: false, error: 'Publish your event first before running the Door Prize draw.' });
    if (rec.meta.prizesDrawn) {
      return res.status(409).json({ ok: false, error: 'Door Prize draw has already been completed and locked for this event.' });
    }
    const drawRes = runEqslPrizeDraw(rec.qsosByCall, Math.floor(Number(body.prizeCount) || 0));
    if (!drawRes.ok) return res.status(400).json({ ok: false, error: drawRes.error });
    rec.prizes = drawRes.prizes;
    rec.meta = {
      ...rec.meta,
      prizeTotal: drawRes.prizes.total,
      prizesDrawn: true,
      prizesDrawnAt: drawRes.prizes.drawnAt,
    };
    return res.json({ ok: true, event: rec.meta, prizes: drawRes.prizes });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'eQSL relay error' });
  }
});

// --- Usage Telemetry & Owner Admin Console API ---
const USAGE_CALL_RE = /^(?=.*[A-Z])(?=.*\d)[A-Z0-9/]{3,15}$/;
const USAGE_DEL_RE = /^[A-Z0-9/]{2,15}$/;
const USAGE_MODES = new Set(['main', 'ncs']);
const USAGE_MAX_RECORDS = 2000;
const USAGE_DEDUP_MS = 60 * 60 * 1000; // skip redundant writes within 1h per call+mode+op
const ADMIN_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const ADMIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const ADMIN_MAX_FAILS = 5;

const USAGE_PAGES = new Set(['main', 'ncs', 'qsl']);
const USAGE_VID_RE = /^[A-Za-z0-9_-]{8,40}$/;
const VISITOR_DEDUP_MS = 15 * 60 * 1000;
const VISITOR_MAX_EVENTS = 25000;

const usageStore = new Map(); // callsign -> record
const usagePingRl = new Map(); // ip -> { count, windowStart }
const visitorEvents = []; // { ts, visitorKey, ipHash, page, country, identType, callsign }
const visitorDedupMap = new Map(); // visitorKey|page|identType -> ts
const adminSessions = new Map(); // token -> { expiresAt, method }
const adminFailMap = new Map(); // ip -> { count, lockUntil }
let adminClaimedCred = null; // { saltHex, hashHex, createdAt } (in-memory dev fallback only)

function getClientIpKey(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return (fwd || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function computeDailyIpHashNode(rawIp) {
  const salt = String(process.env.VISITOR_HASH_SALT || process.env.ADMIN_CACHE_KEY || 'talkmap-dev-visitor-salt-v1');
  const utcDay = new Date().toISOString().slice(0, 10);
  return crypto
    .createHash('sha256')
    .update(`${salt}:${utcDay}:${String(rawIp || 'anon').slice(0, 64)}`)
    .digest('hex')
    .slice(0, 16);
}

function resolveVisitorIdentityNode(req, rawVid) {
  const ipHash = computeDailyIpHashNode(getClientIpKey(req));
  const cleanVid = String(rawVid || '').trim();
  const hasToken = USAGE_VID_RE.test(cleanVid);
  const visitorKey = hasToken ? `t:${cleanVid}` : `i:${ipHash}`;
  const hdrCountry = String(req.headers['cf-ipcountry'] || req.headers['x-country'] || '').trim().toUpperCase();
  const country = /^[A-Z]{2}$/.test(hdrCountry) && hdrCountry !== 'T1' ? hdrCountry : 'XX';
  return { visitorKey, ipHash, country, hasToken };
}

function recordVisitorNode(req, { rawVid, page, callsign }) {
  const cleanPage = USAGE_PAGES.has(page) ? page : 'main';
  const cleanCall = USAGE_CALL_RE.test(String(callsign || '')) ? String(callsign).toUpperCase() : '';
  const identType = cleanCall ? 'callsign' : 'anon';
  const ident = resolveVisitorIdentityNode(req, rawVid);
  const now = Date.now();
  const dedupKey = `${ident.visitorKey}|${cleanPage}|${identType}`;
  const last = visitorDedupMap.get(dedupKey) || 0;
  if (now - last < VISITOR_DEDUP_MS) {
    return { written: false, skipped: true };
  }
  if (visitorDedupMap.size > 4000) visitorDedupMap.clear();
  visitorDedupMap.set(dedupKey, now);
  visitorEvents.push({
    ts: now,
    visitorKey: ident.visitorKey,
    ipHash: ident.ipHash,
    page: cleanPage,
    country: ident.country,
    identType,
    callsign: cleanCall,
  });
  if (visitorEvents.length > VISITOR_MAX_EVENTS) {
    visitorEvents.splice(0, visitorEvents.length - VISITOR_MAX_EVENTS);
  }
  return { written: true };
}

function checkUsagePingRate(ip) {
  const now = Date.now();
  const cur = usagePingRl.get(ip);
  if (!cur || now - cur.windowStart >= 60000) {
    usagePingRl.set(ip, { count: 1, windowStart: now });
    return true;
  }
  if (cur.count >= 20) return false;
  cur.count++;
  return true;
}

function sanitizeUsageOperator(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9/ -]/g, '').trim().slice(0, 20);
}

function hashAdminPasswordNode(password, saltHex) {
  return crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), 32).toString('hex');
}

function verifyAdminPasswordNode(password, cred) {
  if (!cred || !cred.saltHex || !cred.hashHex) return false;
  const derived = Buffer.from(hashAdminPasswordNode(password, cred.saltHex), 'hex');
  const expected = Buffer.from(cred.hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function getAdminAuthModeNode() {
  if (String(process.env.ADMIN_CACHE_KEY || '').trim()) return 'env_key';
  if (adminClaimedCred) return 'password';
  return 'setup_required';
}

function createAdminSessionNode(method) {
  const now = Date.now();
  if (adminSessions.size > 100) {
    for (const [k, v] of adminSessions) {
      if (!v || v.expiresAt <= now) adminSessions.delete(k);
    }
  }
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = now + ADMIN_SESSION_TTL_MS;
  adminSessions.set(token, { expiresAt, method });
  return { token, expiresAt };
}

function recordUsageNode(rawCall, rawMode, rawOperator) {
  const callsign = String(rawCall || '').trim().toUpperCase();
  const mode = String(rawMode || '').trim().toLowerCase();
  const operator = sanitizeUsageOperator(rawOperator);
  if (!USAGE_CALL_RE.test(callsign) || !USAGE_MODES.has(mode)) {
    return { ok: false, error: 'Invalid callsign or mode.' };
  }
  const now = Date.now();
  const prev = usageStore.get(callsign);
  if (!prev && usageStore.size >= USAGE_MAX_RECORDS) {
    return { ok: true, skipped: true };
  }
  if (prev) {
    const modeLast = mode === 'ncs' ? prev.ncsLastAccessed : prev.mainLastAccessed;
    const sameOp = !operator || operator === (prev.operator || '');
    if (modeLast && now - modeLast < USAGE_DEDUP_MS && sameOp) {
      return { ok: true, skipped: true };
    }
  }
  const next = prev
    ? {
        ...prev,
        lastAccessed: now,
        lastMode: mode,
        operator: mode === 'ncs' && operator ? operator : (prev.operator || operator || ''),
        mainLastAccessed: mode === 'main' ? now : (prev.mainLastAccessed || 0),
        ncsLastAccessed: mode === 'ncs' ? now : (prev.ncsLastAccessed || 0),
        mainHits: (prev.mainHits || 0) + (mode === 'main' ? 1 : 0),
        ncsHits: (prev.ncsHits || 0) + (mode === 'ncs' ? 1 : 0),
        totalHits: (prev.totalHits || 0) + 1,
      }
    : {
        callsign,
        firstSeen: now,
        lastAccessed: now,
        lastMode: mode,
        operator: operator || '',
        mainLastAccessed: mode === 'main' ? now : 0,
        ncsLastAccessed: mode === 'ncs' ? now : 0,
        mainHits: mode === 'main' ? 1 : 0,
        ncsHits: mode === 'ncs' ? 1 : 0,
        totalHits: 1,
      };
  usageStore.set(callsign, next);
  return { ok: true };
}

function trackUsageFromHeadersNode(req) {
  const hdrCall = String(req.headers['x-talkmap-call'] || '').trim().toUpperCase();
  const validCall = USAGE_CALL_RE.test(hdrCall) ? hdrCall : '';
  const hdrVid = String(req.headers['x-talkmap-vid'] || '').trim();
  const hdrMode = String(req.headers['x-talkmap-mode'] || '').trim().toLowerCase();
  const page = USAGE_PAGES.has(hdrMode) ? hdrMode : (req.path.startsWith('/eqsl/') ? 'qsl' : 'main');
  if (USAGE_VID_RE.test(hdrVid) || validCall) {
    recordVisitorNode(req, { rawVid: hdrVid, page, callsign: validCall });
  }
  if (!validCall || !USAGE_MODES.has(page)) return;
  recordUsageNode(validCall, page, '');
}

function resolveAdminAuthNode(req) {
  const expectedEnvKey = String(process.env.ADMIN_CACHE_KEY || '').trim();
  const rawAuth = String(req.headers.authorization || '').trim();
  const bearer = /^Bearer\s+/i.test(rawAuth) ? rawAuth.replace(/^Bearer\s+/i, '').trim() : '';
  const xKey = String(req.headers['x-admin-key'] || '').trim();

  if (bearer && /^[0-9a-f]{64}$/i.test(bearer)) {
    const tok = bearer.toLowerCase();
    const sess = adminSessions.get(tok);
    if (sess && sess.expiresAt > Date.now()) {
      return { ok: true, method: sess.method, token: tok };
    }
    if (sess) adminSessions.delete(tok);
  }
  const directKey = bearer || xKey;
  if (expectedEnvKey && directKey && verifyAdminKey(directKey, expectedEnvKey)) {
    return { ok: true, method: 'env_key', token: '' };
  }
  return { ok: false, status: 401, error: 'Admin sign-in required.' };
}

function isAdminLockedNode(ip) {
  const rec = adminFailMap.get(ip);
  if (!rec) return false;
  if (rec.lockUntil && Date.now() < rec.lockUntil) return true;
  if (rec.lockUntil && Date.now() >= rec.lockUntil) adminFailMap.delete(ip);
  return false;
}

function recordAdminFailNode(ip) {
  const now = Date.now();
  const cur = adminFailMap.get(ip) || { count: 0, lockUntil: 0 };
  cur.count += 1;
  if (cur.count >= ADMIN_MAX_FAILS) {
    cur.lockUntil = now + ADMIN_LOCKOUT_MS;
    cur.count = 0;
  }
  adminFailMap.set(ip, cur);
}

app.post('/usage/ping', express.json({ limit: '2kb' }), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIpKey(req);
  if (!checkUsagePingRate(ip)) {
    return res.status(429).json({ ok: false, error: 'Too many requests' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const rawPage = String(body.page || body.mode || '').trim().toLowerCase();
  if (!USAGE_PAGES.has(rawPage)) {
    return res.status(400).json({ ok: false, error: 'Invalid page or mode.' });
  }
  const callsign = String(body.callsign || '').trim().toUpperCase();
  const hasValidCall = USAGE_CALL_RE.test(callsign);
  if (callsign && !hasValidCall) {
    return res.status(400).json({ ok: false, error: 'Invalid callsign.' });
  }
  const rawVid = String(body.visitorId || req.headers['x-talkmap-vid'] || '').trim();
  const visRes = recordVisitorNode(req, { rawVid, page: rawPage, callsign: hasValidCall ? callsign : '' });

  if (!hasValidCall || !USAGE_MODES.has(rawPage)) {
    return res.json({ ok: true, visitorTracked: Boolean(visRes.written), skipped: Boolean(visRes.skipped) });
  }
  const result = recordUsageNode(callsign, rawPage, body.operator);
  if (!result.ok) {
    return res.status(400).json(result);
  }
  return res.json({ ...result, visitorTracked: Boolean(visRes.written) });
});

app.get('/admin/usage/status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const mode = getAdminAuthModeNode();
  return res.json({ ok: true, mode, configured: mode !== 'setup_required' });
});

app.post('/admin/usage/setup', express.json({ limit: '2kb' }), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIpKey(req);
  if (isAdminLockedNode(ip)) {
    return res.status(429).json({ ok: false, error: 'Too many attempts. Try again in 15 minutes.' });
  }
  const mode = getAdminAuthModeNode();
  if (mode === 'env_key') {
    recordAdminFailNode(ip);
    return res.status(409).json({ ok: false, error: 'Admin access is already configured via ADMIN_CACHE_KEY.' });
  }
  if (mode === 'password') {
    recordAdminFailNode(ip);
    return res.status(409).json({ ok: false, error: 'Admin password has already been claimed.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const password = String(body.password || '');
  if (password.length < 10 || password.length > 128) {
    recordAdminFailNode(ip);
    return res.status(400).json({ ok: false, error: 'Choose an admin password between 10 and 128 characters.' });
  }
  adminFailMap.delete(ip);
  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashHex = hashAdminPasswordNode(password, saltHex);
  adminClaimedCred = { saltHex, hashHex, createdAt: Date.now() };
  const sess = createAdminSessionNode('password');
  return res.json({ ok: true, token: sess.token, expiresAt: sess.expiresAt, method: 'password' });
});

app.post('/admin/usage/login', express.json({ limit: '2kb' }), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIpKey(req);
  if (isAdminLockedNode(ip)) {
    return res.status(429).json({ ok: false, error: 'Too many failed attempts. Try again in 15 minutes.' });
  }
  const mode = getAdminAuthModeNode();
  if (mode === 'setup_required') {
    return res.status(409).json({ ok: false, error: 'Set up an admin password first.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const secret = String(body.secret || body.password || '').trim();
  if (!secret) {
    return res.status(400).json({ ok: false, error: 'Enter your admin key or password.' });
  }
  let valid = false;
  if (mode === 'env_key') {
    valid = verifyAdminKey(secret, String(process.env.ADMIN_CACHE_KEY || '').trim());
  } else {
    valid = verifyAdminPasswordNode(String(body.secret || body.password || ''), adminClaimedCred);
  }
  if (!valid) {
    recordAdminFailNode(ip);
    return res.status(401).json({ ok: false, error: 'Invalid admin credentials.' });
  }
  adminFailMap.delete(ip);
  const sess = createAdminSessionNode(mode);
  return res.json({ ok: true, token: sess.token, expiresAt: sess.expiresAt, method: mode });
});

app.post('/admin/usage/logout', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rawAuth = String(req.headers.authorization || '').trim();
  const bearer = /^Bearer\s+/i.test(rawAuth) ? rawAuth.replace(/^Bearer\s+/i, '').trim().toLowerCase() : '';
  if (bearer) adminSessions.delete(bearer);
  return res.json({ ok: true });
});

app.get('/admin/usage', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = resolveAdminAuthNode(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const users = Array.from(usageStore.values())
    .map((u) => {
      const base = stripEqslBaseCall(u.callsign);
      const perm = normalizeEqslPerm(eqslPermStore.get(String(u.callsign || '').toUpperCase()) || eqslPermStore.get(base));
      return { ...u, perm };
    })
    .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const vipPerms = Array.from(eqslPermStore.entries())
    .map(([callsign, p]) => ({ callsign, ...normalizeEqslPerm(p) }))
    .filter((p) => p.multiEvent || p.noExpiry)
    .sort((a, b) => a.callsign.localeCompare(b.callsign));
  let active24h = 0;
  let active7d = 0;
  let mainUsers = 0;
  let ncsUsers = 0;
  for (const u of users) {
    if (now - (u.lastAccessed || 0) <= dayMs) active24h++;
    if (now - (u.lastAccessed || 0) <= 7 * dayMs) active7d++;
    if ((u.mainHits || 0) > 0) mainUsers++;
    if ((u.ncsHits || 0) > 0) ncsUsers++;
  }
  return res.json({
    ok: true,
    storage: 'memory',
    totalCallsigns: users.length,
    active24h,
    active7d,
    mainUsers,
    ncsUsers,
    users,
    vipPerms,
    defaultMaxEvents: EQSL_DEFAULT_MAX_EVENTS,
  });
});

app.get('/admin/usage/visitors', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = resolveAdminAuthNode(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

  const rawWin = String(req.query.window || '7d').trim().toLowerCase();
  const winKey = rawWin === '24h' || rawWin === '30d' ? rawWin : '7d';
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const cut24 = now - dayMs;
  const cut7 = now - 7 * dayMs;
  const cut30 = now - 30 * dayMs;
  const winCut = winKey === '24h' ? cut24 : (winKey === '30d' ? cut30 : cut7);

  const uniq24 = new Set();
  const uniq7 = new Set();
  const uniq30 = new Set();
  const net24 = new Set();
  const net7 = new Set();
  const net30 = new Set();

  const winAll = new Set();
  const winConf = new Set();
  const winNets = new Set();
  const pageStats = {
    main: { all: new Set(), conf: new Set(), beacons: 0 },
    ncs: { all: new Set(), conf: new Set(), beacons: 0 },
    qsl: { all: new Set(), conf: new Set(), beacons: 0 },
  };
  const countryMap = new Map();

  for (const ev of visitorEvents) {
    if (ev.ts < cut30) continue;
    uniq30.add(ev.visitorKey);
    if (ev.ipHash) net30.add(ev.ipHash);
    if (ev.ts >= cut7) {
      uniq7.add(ev.visitorKey);
      if (ev.ipHash) net7.add(ev.ipHash);
    }
    if (ev.ts >= cut24) {
      uniq24.add(ev.visitorKey);
      if (ev.ipHash) net24.add(ev.ipHash);
    }
    if (ev.ts >= winCut) {
      winAll.add(ev.visitorKey);
      if (ev.identType === 'callsign') winConf.add(ev.visitorKey);
      if (ev.ipHash) winNets.add(ev.ipHash);
      const ps = pageStats[ev.page];
      if (ps) {
        ps.all.add(ev.visitorKey);
        if (ev.identType === 'callsign') ps.conf.add(ev.visitorKey);
        ps.beacons += 1;
      }
      const cKey = ev.country || 'XX';
      let cEntry = countryMap.get(cKey);
      if (!cEntry) {
        cEntry = { all: new Set(), nets: new Set() };
        countryMap.set(cKey, cEntry);
      }
      cEntry.all.add(ev.visitorKey);
      if (ev.ipHash) cEntry.nets.add(ev.ipHash);
    }
  }

  const pages = ['main', 'ncs', 'qsl'].map((pKey) => {
    const ps = pageStats[pKey];
    const total = ps.all.size;
    const conf = Math.min(total, ps.conf.size);
    return {
      page: pKey,
      visitors: total,
      configured: conf,
      anonymous: Math.max(0, total - conf),
      beacons: ps.beacons,
    };
  });

  const countries = Array.from(countryMap.entries())
    .map(([country, entry]) => ({
      country,
      visitors: entry.all.size,
      networks: entry.nets.size,
    }))
    .filter((c) => c.visitors > 0)
    .sort((a, b) => b.visitors - a.visitors)
    .slice(0, 12);

  const winTotal = winAll.size;
  const winConfCnt = Math.min(winTotal, winConf.size);

  return res.json({
    ok: true,
    configured: true,
    writeEnabled: true,
    storage: 'memory',
    dataset: 'talkmap_visitors',
    window: winKey,
    summary: {
      unique24h: uniq24.size,
      unique7d: uniq7.size,
      unique30d: uniq30.size,
      networks24h: net24.size,
      networks7d: net7.size,
      networks30d: net30.size,
    },
    ratio: {
      total: winTotal,
      configured: winConfCnt,
      anonymous: Math.max(0, winTotal - winConfCnt),
      networks: winNets.size,
    },
    pages,
    countries,
    generatedAt: now,
  });
});

app.post('/admin/usage/perm', express.json({ limit: '2kb' }), (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = resolveAdminAuthNode(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const call = stripEqslBaseCall(body.callsign || '');
  if (!call) {
    return res.status(400).json({ ok: false, error: 'Enter a valid amateur radio callsign.' });
  }
  const norm = normalizeEqslPerm({
    multiEvent: body.multiEvent,
    noExpiry: body.noExpiry,
    maxEvents: body.maxEvents,
    updatedAt: Date.now(),
  });
  if (!norm.multiEvent && !norm.noExpiry) {
    eqslPermStore.delete(call);
    return res.json({ ok: true, callsign: call, removed: true, perm: normalizeEqslPerm(null) });
  }
  eqslPermStore.set(call, norm);
  return res.json({ ok: true, callsign: call, removed: false, perm: norm });
});

app.delete('/admin/usage/:call', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = resolveAdminAuthNode(req);
  if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });
  const call = String(req.params.call || '').trim().toUpperCase();
  if (!USAGE_DEL_RE.test(call)) {
    return res.status(400).json({ ok: false, error: 'Invalid callsign.' });
  }
  const deleted = usageStore.delete(call);
  return res.json({ ok: true, callsign: call, deleted });
});

// Block direct HTTP access to server/config source files
const BLOCKED_FILES = new Set([
  '/server.js',
  '/worker.js',
  '/wrangler.jsonc',
  '/package.json',
  '/package-lock.json',
  '/.env',
  '/.env.example',
]);
app.use((req, res, next) => {
  if (BLOCKED_FILES.has(req.path)) {
    return res.status(404).end();
  }
  next();
});

app.use(express.static(__dirname, { dotfiles: 'ignore', index: 'index.html' }));

app.listen(PORT, HOST, () => {
  console.log(`TalkMap server running at http://${HOST}:${PORT}`);
});
