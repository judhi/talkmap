import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

const app = express();

const qrzCache = new Map();
let cachedSessionKey = null;

function extractTag(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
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

// --- QRZ XML Lookup Proxy (ported from worker.js, in-memory cache) ---
app.get('/api/qrz', async (req, res) => {
  const call = String(req.query.call || '').trim().toUpperCase();
  if (!call) {
    return res.status(400).json({ error: 'Missing ?call=' });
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
    if (!cachedSessionKey) {
      cachedSessionKey = await getQrzSessionKey();
    }
    if (!cachedSessionKey) {
      return res.status(502).json({ call, error: 'QRZ authentication failed', image: null });
    }

    let lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
    let xml = await (await fetch(lookupUrl)).text();

    if (xml.includes('<Error>Session Timeout') || xml.includes('<Error>Invalid session key')) {
      cachedSessionKey = await getQrzSessionKey();
      if (!cachedSessionKey) {
        return res.status(502).json({ call, error: 'QRZ re-authentication failed', image: null });
      }
      lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
      xml = await (await fetch(lookupUrl)).text();
    }

    const error = extractTag(xml, 'Error');
    if (error) {
      return res.status(404).json({ call, error, image: null });
    }

    const payload = {
      call: extractTag(xml, 'call') || call,
      fname: extractTag(xml, 'fname'),
      name: extractTag(xml, 'name'),
      country: extractTag(xml, 'country'),
      grid: extractTag(xml, 'grid'),
      image: extractTag(xml, 'image'),
    };

    qrzCache.set(call, {
      data: payload,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    res.setHeader('X-Cache', 'MISS');
    return res.json(payload);
  } catch (err) {
    return res.status(502).json({
      call,
      error: err instanceof Error ? err.message : 'QRZ lookup failed',
      image: null,
    });
  }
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
