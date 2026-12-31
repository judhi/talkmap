const ALLOWED_ORIGIN = "https://judhi.github.io";
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const CALLSIGN_RE = /^[A-Z0-9/]{2,15}$/;
let cachedSessionKey = null;
let qrzCacheVersion = "2";

async function getQrzSessionKey(env) {
  const loginUrl = `https://xmldata.qrz.com/xml/current/?username=${encodeURIComponent(env.QRZ_USER)}&password=${encodeURIComponent(env.QRZ_PASS)}&agent=TalkMapProxy1.0`;
  const res = await fetch(loginUrl);
  const xml = await res.text();
  const match = xml.match(/<Key>([^<]+)<\/Key>/);
  return match ? match[1] : null;
}

function extractTag(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? match[1].trim() : null;
}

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
  const g = String(grid || "").trim().toUpperCase();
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
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (ver) u.searchParams.set("v", String(ver));
    return u.toString();
  } catch {
    return null;
  }
}

function readAdminKey(request) {
  const auth = String(request.headers.get("Authorization") || "").trim();
  if (/^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, "").trim();
  }
  return String(request.headers.get("X-Admin-Key") || "").trim();
}

async function verifyAdminKey(provided, expected) {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(provided || ""))),
    crypto.subtle.digest("SHA-256", enc.encode(String(expected || ""))),
  ]);
  const a = new Uint8Array(hashA);
  const b = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function getQrzCacheVersion(env) {
  if (env && env.TALKMAP_META && typeof env.TALKMAP_META.get === "function") {
    const stored = await env.TALKMAP_META.get("qrz_cache_version");
    if (stored) return stored;
  }
  return qrzCacheVersion;
}

function buildQrzCacheKey(call, ver) {
  return new Request(
    `https://talkmap.judhi.workers.dev/?call=${encodeURIComponent(call)}&v=${encodeURIComponent(ver)}`
  );
}

async function fetchQrzProfile(env, call, imgVer) {
  if (!cachedSessionKey) {
    cachedSessionKey = await getQrzSessionKey(env);
  }
  if (!cachedSessionKey) {
    return { status: 502, error: "QRZ authentication failed" };
  }

  let lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
  let xml = await (await fetch(lookupUrl)).text();

  if (xml.includes("<Error>Session Timeout") || xml.includes("<Error>Invalid session key")) {
    cachedSessionKey = await getQrzSessionKey(env);
    if (!cachedSessionKey) {
      return { status: 502, error: "QRZ re-authentication failed" };
    }
    lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
    xml = await (await fetch(lookupUrl)).text();
  }

  const error = extractTag(xml, "Error");
  if (error) {
    return { status: 404, error };
  }

  const grid = extractTag(xml, "grid");
  const exactCoord = parseValidLatLon(extractTag(xml, "lat"), extractTag(xml, "lon"));
  const gridCoord = !exactCoord && grid ? gridToLatLon(grid) : null;
  const finalCoord = exactCoord || gridCoord;
  const rawImage = extractTag(xml, "image");
  const payload = {
    call: extractTag(xml, "call") || call,
    fname: extractTag(xml, "fname"),
    name: extractTag(xml, "name"),
    nickname: extractTag(xml, "nickname"),
    addr2: extractTag(xml, "addr2"),
    state: extractTag(xml, "state"),
    country: extractTag(xml, "country"),
    land: extractTag(xml, "land"),
    ccode: extractTag(xml, "ccode"),
    dxcc: extractTag(xml, "dxcc"),
    grid: grid || null,
    lat: finalCoord ? finalCoord.lat : null,
    lon: finalCoord ? finalCoord.lon : null,
    coordSource: exactCoord ? "qrz" : gridCoord ? "grid" : null,
    timezone: extractTag(xml, "TimeZone"),
    gmtOffset: extractTag(xml, "GMTOffset"),
    cqzone: extractTag(xml, "cqzone"),
    ituzone: extractTag(xml, "ituzone"),
    moddate: extractTag(xml, "moddate"),
    image: imgVer ? appendImageVersion(rawImage, imgVer) : rawImage,
    ...(imgVer ? { imgVer: String(imgVer) } : {}),
  };

  return { status: 200, payload };
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#x27;/gi, "'");
}

function readLogbookKey(request) {
  const key = String(request.headers.get("X-QRZ-Logbook-Key") || "").trim();
  if (!key || key.length > 64 || !/^[A-Za-z0-9-]+$/.test(key)) return null;
  return key;
}

const QRZ_KNOWN_KEYS = "RESULT|STATUS|REASON|COUNT|CONFIRMED|CONFIRM|DXCC_COUNT|DXCC|LOGID|LOGIDS|DATA|EXTENDED|CALLSIGN|CALL|USER|BOOKID|BOOK_NAME|BOOK|LOGBOOK|MODE|SUBMODE|OPTION|NAME|START_DATE|END_DATE|OWNER|TOTAL|ACTION|MESSAGE|ERROR|ADIF";
const QRZ_KV_SPLIT_RE = /[\r\n]*&(?=[A-Za-z][A-Za-z0-9_]*=)|[\r\n]+(?=[A-Za-z][A-Za-z0-9_]*=)/;

function parseQrzKvResponse(rawText) {
  const out = {};
  const text = String(rawText || "").replace(/^\uFEFF/, "").trim();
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
  head = head.replace(/&amp;(?=[A-Za-z][A-Za-z0-9_]*=)/gi, "&");

  const parts = head.split(QRZ_KV_SPLIT_RE);
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim().toUpperCase();
    const v = part.slice(eq + 1);
    try {
      out[k] = decodeURIComponent(v.replace(/\+/g, " ")).trim();
    } catch {
      out[k] = v.trim();
    }
  }

  if (out.DATA && typeof out.DATA === "string" && out.DATA.includes("=")) {
    const nestedParts = out.DATA.split(/[&\r\n,;]+/);
    for (const np of nestedParts) {
      const neq = np.indexOf("=");
      if (neq <= 0) continue;
      const nk = np.slice(0, neq).trim().toUpperCase();
      if (!out[nk]) out[nk] = np.slice(neq + 1).trim();
    }
  }
  return out;
}

function getQrzResultStatus(kv) {
  const resVal = String(kv.RESULT || "").trim().toUpperCase();
  const stVal = String(kv.STATUS || "").trim().toUpperCase();
  if (resVal === "OK" || stVal === "OK") return "OK";
  if (resVal === "AUTH" || stVal === "AUTH") return "AUTH";
  return resVal || stVal || "";
}

function buildSanitizedPreview(rawText, apiKey) {
  let s = String(rawText || "").replace(/[\r\n\t]+/g, " ").trim();
  if (apiKey) {
    s = s.split(apiKey).join("[REDACTED]");
  }
  s = s.replace(/\bKEY=[^&\s]+/gi, "KEY=[REDACTED]");
  return s.slice(0, 160);
}

function formatQrzError(kv, httpStatus, fallback) {
  let reason = String(kv.REASON || "").replace(/&EXTENDED=.*$/i, "").trim();
  const wrapped = reason.match(/REASON:\s*([\s\S]*?)(?:\s+EXTENDED:\s*([\s\S]*))?$/i);
  if (wrapped) {
    const main = String(wrapped[1] || "").trim();
    const ext = String(wrapped[2] || "").trim();
    reason = ext ? `${main} (${ext})` : main;
  }
  if (reason) return reason;
  const errField = String(kv.ERROR || kv.MESSAGE || "").trim();
  if (errField) return errField;
  const extField = String(kv.EXTENDED || "").trim();
  if (extField) return extField;
  if (fallback) return fallback;
  return `QRZ Logbook request failed (HTTP ${httpStatus}).`;
}

function parseAdifRecords(adifRaw) {
  const unescaped = decodeHtmlEntities(adifRaw);
  const bodyStart = unescaped.search(/<eoh>/i);
  const body = bodyStart >= 0 ? unescaped.slice(bodyStart + 5) : unescaped;
  const chunks = body.split(/<eor>/i);
  const records = [];
  const fieldRe = /<([a-z0-9_]+):(\d+)(?::[a-z])?>/gi;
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
      rec[name] = chunk.slice(start, start + len).trim();
      fieldRe.lastIndex = start + len;
    }
    if (rec.call) {
      records.push({
        call: rec.call.toUpperCase(),
        qso_date: rec.qso_date || "",
        time_on: rec.time_on || "",
        band: rec.band || "",
        mode: rec.mode || "",
        submode: rec.submode || "",
        freq: rec.freq || "",
        comment: rec.comment || "",
        name: rec.name || "",
        gridsquare: rec.gridsquare || "",
        qth: rec.qth || "",
        country: rec.country || "",
        dxcc: rec.dxcc || "",
        logid: rec.app_qrzlog_logid || rec.logid || "",
        confirmed: String(rec.app_qrzlog_status || rec.qsl_rcvd || "").toUpperCase(),
      });
    }
  }
  return records;
}

function adifField(name, val) {
  const clean = String(val || "").replace(/[\r\n]+/g, " ").trim();
  if (!clean) return "";
  return `<${name}:${clean.length}>${clean}`;
}

function buildAdifFromQso(qso) {
  if (!qso || typeof qso !== "object") return null;
  const call = String(qso.call || "").trim().toUpperCase();
  if (!CALLSIGN_RE.test(call)) return null;
  const qsoDate = String(qso.qso_date || "").replace(/\D/g, "").slice(0, 8);
  const timeOn = String(qso.time_on || "").replace(/\D/g, "").slice(0, 6);
  const mode = String(qso.mode || "").trim().toUpperCase().slice(0, 24);
  if (qsoDate.length !== 8 || timeOn.length < 4 || !mode) return null;

  const fields = [
    adifField("CALL", call),
    adifField("QSO_DATE", qsoDate),
    adifField("TIME_ON", timeOn),
    adifField("BAND", String(qso.band || "").trim().slice(0, 12)),
    adifField("MODE", mode),
    adifField("SUBMODE", String(qso.submode || "").trim().toUpperCase().slice(0, 24)),
    adifField("FREQ", String(qso.freq || "").replace(/[^0-9.]/g, "").slice(0, 14)),
    adifField("TX_PWR", String(qso.tx_pwr || "").replace(/[^0-9.]/g, "").slice(0, 10)),
    adifField("RST_SENT", String(qso.rst_sent || "59").trim().slice(0, 8)),
    adifField("RST_RCVD", String(qso.rst_rcvd || "59").trim().slice(0, 8)),
    adifField("NAME", String(qso.name || "").trim().slice(0, 64)),
    adifField("GRIDSQUARE", String(qso.gridsquare || "").trim().toUpperCase().slice(0, 10)),
    adifField("QTH", String(qso.qth || "").trim().slice(0, 80)),
    adifField("COUNTRY", String(qso.country || "").trim().slice(0, 64)),
    adifField("MY_GRIDSQUARE", String(qso.my_gridsquare || "").trim().toUpperCase().slice(0, 10)),
    adifField("STATION_CALLSIGN", String(qso.station_callsign || "").trim().toUpperCase().slice(0, 16)),
    adifField("COMMENT", String(qso.comment || "").trim().slice(0, 200)),
  ].filter(Boolean);

  return fields.join(" ") + " <EOR>";
}

async function callQrzLogbookApi(paramsObj) {
  const body = new URLSearchParams(paramsObj);
  const res = await fetch("https://logbook.qrz.com/api", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "TalkMap/3.0",
    },
    body: body.toString(),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, raw: text, kv: parseQrzKvResponse(text) };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // --- Owner-Only QRZ Photo Cache Purge (no public CORS, fail-closed) ---
    if (url.pathname === "/admin/purge-qrz") {
      const jsonHeaders = {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      };
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ error: "Method not allowed" }), {
          status: 405,
          headers: jsonHeaders,
        });
      }

      const expectedKey = String(env.ADMIN_CACHE_KEY || "").trim();
      if (!expectedKey) {
        return new Response(
          JSON.stringify({ error: "Admin purge disabled (ADMIN_CACHE_KEY not configured)" }),
          { status: 503, headers: jsonHeaders }
        );
      }

      const providedKey = readAdminKey(request);
      if (!providedKey || !(await verifyAdminKey(providedKey, expectedKey))) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: jsonHeaders,
        });
      }

      let body = {};
      try {
        const parsed = await request.json();
        if (parsed && typeof parsed === "object") body = parsed;
      } catch {
        body = {};
      }

      const cache = caches.default;
      const scope = String(body.scope || "").trim().toLowerCase();

      if (scope === "all") {
        const nextVer = String(Date.now());
        qrzCacheVersion = nextVer;
        const hasKv = Boolean(env.TALKMAP_META && typeof env.TALKMAP_META.put === "function");
        if (hasKv) {
          await env.TALKMAP_META.put("qrz_cache_version", nextVer);
        }
        return new Response(
          JSON.stringify({
            ok: true,
            action: "purge_all",
            cacheVersion: nextVer,
            globalInvalidation: hasKv,
            note: hasKv
              ? "Cache version updated globally via KV."
              : "Cache version bumped for this edge isolate. For instant global purge across all Cloudflare regions, use Cloudflare Dashboard -> Caching -> Purge Cache or bind a TALKMAP_META KV namespace.",
          }),
          { status: 200, headers: jsonHeaders }
        );
      }

      const call = String(body.call || "").trim().toUpperCase();
      if (!call || !CALLSIGN_RE.test(call)) {
        return new Response(
          JSON.stringify({ error: 'Provide a valid "call" or { "scope": "all" }' }),
          { status: 400, headers: jsonHeaders }
        );
      }

      const ver = await getQrzCacheVersion(env);
      const cacheKey = buildQrzCacheKey(call, ver);
      const legacyKey = new Request(`https://talkmap.judhi.workers.dev/?call=${encodeURIComponent(call)}`);
      const [delVersioned, delLegacy] = await Promise.all([
        cache.delete(cacheKey),
        cache.delete(legacyKey),
      ]);
      const deleted = Boolean(delVersioned || delLegacy);

      if (body.refetch === false) {
        return new Response(
          JSON.stringify({
            ok: true,
            action: "purge_call",
            call,
            deleted,
            refetched: false,
            cacheVersion: ver,
          }),
          { status: 200, headers: jsonHeaders }
        );
      }

      const imgVer = String(Date.now());
      const result = await fetchQrzProfile(env, call, imgVer);
      if (result.status !== 200) {
        return new Response(
          JSON.stringify({
            ok: true,
            action: "purge_call",
            call,
            deleted,
            refetched: false,
            cacheVersion: ver,
            error: result.error,
          }),
          { status: 200, headers: jsonHeaders }
        );
      }

      const payloadStr = JSON.stringify(result.payload);
      const responseToCache = new Response(payloadStr, {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}`,
        },
      });
      ctx.waitUntil(cache.put(cacheKey, responseToCache.clone()));

      return new Response(
        JSON.stringify({
          ok: true,
          action: "purge_call",
          call,
          deleted,
          refetched: true,
          cacheVersion: ver,
          image: result.payload.image,
          imgVer,
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    // --- Live SVG Card for QRZ Bio (bypasses iframe sandbox) ---
    if (url.pathname === "/live-card.svg") {
      const tg = url.searchParams.get("tg") || "91"; // default TG (override with ?tg=94)
      const title = url.searchParams.get("title") || "TalkMap Live";
      const esc = (s) => String(s || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

      let call = "LISTENING...";
      let name = "BrandMeister DMR";
      let sub = `TG ${tg}`;
      let statusTxt = "MONITORING";
      let statusColor = "#34d399";
      let timeTxt = new Date().toISOString().slice(11, 19) + " UTC";

      try {
        const bmRes = await fetch("https://api.brandmeister.network/v2/lastheard?limit=25", {
          cf: { cacheTtl: 10, cacheEverything: true },
        });
        if (bmRes.ok) {
          const rows = await bmRes.json();
          const match = (Array.isArray(rows) ? rows : []).find(
            (r) => String(r.DestinationID || r.Talkgroup || "") === String(tg)
          ) || (Array.isArray(rows) ? rows[0] : null);

          if (match) {
            call = (match.SourceCall || match.Callsign || "UNKNOWN").toUpperCase();
            name = match.SourceName || match.Name || "DMR Operator";
            const dest = match.DestinationID || match.Talkgroup || tg;
            const slot = match.Slot ? `TS${match.Slot}` : "";
            sub = `TG ${dest}${slot ? " • " + slot : ""}`;
            const isLive = !match.Stop || match.Stop === 0;
            statusTxt = isLive ? "LIVE NOW" : "LAST HEARD";
            statusColor = isLive ? "#ef4444" : "#34d399";
          }
        }
      } catch (err) {
        statusTxt = "OFFLINE";
        statusColor = "#94a3b8";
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

  <!-- Header -->
  <text x="18" y="23" font-family="Segoe UI, Arial, sans-serif" font-size="13" font-weight="700" fill="#e2e8f0">${esc(title)} <tspan fill="#38bdf8">by A65IV</tspan></text>
  <circle cx="536" cy="18" r="5" fill="${statusColor}"/>
  <text x="548" y="22" font-family="Segoe UI, Arial, sans-serif" font-size="11" font-weight="700" fill="${statusColor}">${esc(statusTxt)}</text>

  <!-- Main Callsign & Details -->
  <text x="20" y="92" font-family="Segoe UI, Arial, sans-serif" font-size="42" font-weight="700" fill="#38bdf8">${esc(call)}</text>
  <text x="22" y="120" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="500" fill="#f1f5f9">${esc(name)}</text>

  <!-- Right Side Badge & Timestamp -->
  <rect x="468" y="54" width="150" height="32" rx="8" fill="#0c4a6e" fill-opacity="0.45" stroke="#38bdf8" stroke-width="1"/>
  <text x="543" y="75" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700" fill="#7dd3fc">${esc(sub)}</text>
  <text x="618" y="120" text-anchor="end" font-family="monospace" font-size="12" fill="#94a3b8">${esc(timeTxt)}</text>
</svg>`;

      return new Response(svg, {
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "no-cache, no-store, must-revalidate",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    const origin = request.headers.get("Origin");
    const corsHeaders = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-QRZ-Logbook-Key",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }
    if (origin && origin !== ALLOWED_ORIGIN) {
      return new Response("Forbidden", { status: 403 });
    }

    // --- Stateless BYOAK QRZ Logbook Relay (never stores/logs keys; no DELETE) ---
    if (
      url.pathname === "/logbook/status" ||
      url.pathname === "/logbook/fetch" ||
      url.pathname === "/logbook/insert"
    ) {
      const lbHeaders = {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      };
      if (request.method !== "POST") {
        return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), {
          status: 405,
          headers: lbHeaders,
        });
      }

      const apiKey = readLogbookKey(request);
      if (!apiKey) {
        return new Response(JSON.stringify({ ok: false, error: "Missing or invalid X-QRZ-Logbook-Key header" }), {
          status: 400,
          headers: lbHeaders,
        });
      }

      let body = {};
      try {
        const parsed = await request.json();
        if (parsed && typeof parsed === "object") body = parsed;
      } catch {
        body = {};
      }

      try {
        if (url.pathname === "/logbook/status") {
          const upstream = await callQrzLogbookApi({ KEY: apiKey, ACTION: "STATUS" });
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
          const isOk = st === "OK" || (!st && upstream.status === 200 && hasMeta && !upstream.kv.REASON && !upstream.kv.ERROR);
          if (!isOk) {
            const keys = Object.keys(upstream.kv).filter((k) => k !== "ADIF");
            const preview = buildSanitizedPreview(upstream.raw, apiKey);
            const fallback = st === "AUTH"
              ? "Invalid QRZ Logbook API key or XML Logbook Data subscription required."
              : `QRZ Logbook status check failed (HTTP ${upstream.status}${st ? `, status=${st}` : ""}${keys.length ? `, keys=[${keys.join(",")}]` : ""}${preview ? `, body="${preview}"` : ""}).`;
            return new Response(
              JSON.stringify({
                ok: false,
                status: st || "FAIL",
                error: formatQrzError(upstream.kv, upstream.status, fallback),
              }),
              { status: st === "AUTH" ? 401 : 400, headers: lbHeaders }
            );
          }
          const countRaw = upstream.kv.COUNT || upstream.kv.CONFIRM || "0";
          const count = Number(String(countRaw).replace(/\D/g, "")) || 0;
          return new Response(
            JSON.stringify({
              ok: true,
              status: "OK",
              callsign: String(upstream.kv.CALLSIGN || upstream.kv.CALL || upstream.kv.OWNER || "").trim().toUpperCase(),
              bookName: String(upstream.kv.BOOK_NAME || "").trim(),
              bookId: String(upstream.kv.BOOKID || "").trim(),
              count,
              confirmed: Number(String(upstream.kv.CONFIRMED || "0").replace(/\D/g, "")) || 0,
              dxccCount: Number(String(upstream.kv.DXCC_COUNT || "0").replace(/\D/g, "")) || 0,
            }),
            { status: 200, headers: lbHeaders }
          );
        }

        if (url.pathname === "/logbook/fetch") {
          const maxNum = Math.min(500, Math.max(1, Number(body.max) || 250));
          const afterId = Math.max(0, Number(body.afterLogId) || 0);
          const opts = [`MAX:${maxNum}`];
          if (afterId > 0) opts.push(`AFTERLOGID:${afterId}`);
          const callFilter = String(body.call || "").trim().toUpperCase();
          if (callFilter && CALLSIGN_RE.test(callFilter)) {
            opts.push(`CALL:${callFilter}`);
          }
          const upstream = await callQrzLogbookApi({
            KEY: apiKey,
            ACTION: "FETCH",
            OPTION: opts.join(","),
          });
          const st = getQrzResultStatus(upstream.kv);
          const reasonText = formatQrzError(upstream.kv, upstream.status, "");
          const isEmptyAfterWatermark =
            st !== "AUTH" &&
            (/no\s+(?:log\s+|matching\s+)?(?:records?|qs|entries|match)|not found|0\s+records|empty/i.test(reasonText) ||
              (st === "OK" && !upstream.kv.ADIF));
          if (st !== "OK" && !isEmptyAfterWatermark) {
            const fallback = st === "AUTH"
              ? "Invalid QRZ Logbook API key."
              : `QRZ Logbook fetch failed (HTTP ${upstream.status}).`;
            return new Response(
              JSON.stringify({
                ok: false,
                status: st || "FAIL",
                error: reasonText || fallback,
              }),
              { status: st === "AUTH" ? 401 : 400, headers: lbHeaders }
            );
          }
          const records = upstream.kv.ADIF ? parseAdifRecords(upstream.kv.ADIF) : [];
          let maxLogId = afterId;
          for (const r of records) {
            const n = Number(String(r.logid || "").replace(/\D/g, ""));
            if (Number.isFinite(n) && n > maxLogId) maxLogId = n;
          }
          return new Response(
            JSON.stringify({
              ok: true,
              status: "OK",
              count: records.length,
              maxLogId,
              records,
            }),
            { status: 200, headers: lbHeaders }
          );
        }

        // /logbook/insert
        const adif = buildAdifFromQso(body.qso);
        if (!adif) {
          return new Response(
            JSON.stringify({ ok: false, error: "Invalid QSO fields (call, qso_date YYYYMMDD, time_on HHMM, mode required)." }),
            { status: 400, headers: lbHeaders }
          );
        }
        const upstream = await callQrzLogbookApi({
          KEY: apiKey,
          ACTION: "INSERT",
          ADIF: adif,
        });
        const st = getQrzResultStatus(upstream.kv);
        if (st !== "OK") {
          return new Response(
            JSON.stringify({
              ok: false,
              status: st,
              error: formatQrzError(upstream.kv, upstream.status, `QRZ Logbook insert failed (HTTP ${upstream.status}).`),
            }),
            { status: st === "AUTH" ? 401 : 400, headers: lbHeaders }
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            status: "OK",
            logid: upstream.kv.LOGID || "",
          }),
          { status: 200, headers: lbHeaders }
        );
      } catch (err) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : "QRZ Logbook relay error",
          }),
          { status: 502, headers: lbHeaders }
        );
      }
    }

    // --- REF030 D-STAR Last Heard JSON Proxy (8s edge cache) ---
    if (url.pathname === "/ref030") {
      const moduleFilter = (url.searchParams.get("module") || "C").trim().toUpperCase().slice(0, 1) || "C";
      const cache = caches.default;
      const cacheKey = new Request(`https://talkmap.judhi.workers.dev/ref030?module=${encodeURIComponent(moduleFilter)}`);
      const cachedRes = await cache.match(cacheKey);
      if (cachedRes) {
        const body = await cachedRes.text();
        return new Response(body, {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json", "X-Cache": "HIT" },
        });
      }

      const decodeHtml = (s) => String(s || "")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#0*39;/g, "'")
        .replace(/&#x27;/gi, "'");

      try {
        const upstream = await fetch("http://ref030.dstargateway.org/", {
          cf: { cacheTtl: 8, cacheEverything: true },
        });
        if (!upstream.ok) {
          return new Response(JSON.stringify({ error: `REF030 upstream HTTP ${upstream.status}`, entries: [] }), {
            status: 502,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const html = await upstream.text();
        const markerIdx = html.search(/Last\s+Heard/i);
        const slice = markerIdx >= 0 ? html.slice(markerIdx) : html;
        const tblMatch = slice.match(/<table\b[^>]*>([\s\S]*?)<\/table>/i);
        const entries = [];
        if (tblMatch) {
          const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
          let rm;
          while ((rm = rowRegex.exec(tblMatch[1])) !== null) {
            const cellMatches = [...rm[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
            if (cellMatches.length < 4) continue;
            const callHtml = cellMatches[0][1];
            const rawCall = decodeHtml(callHtml.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().toUpperCase();
            if (!rawCall || rawCall === "CALLSIGN") continue;
            const call = rawCall.split(/\s+/)[0].replace(/[^A-Z0-9/]/g, "");
            if (!call) continue;

            const mod = decodeHtml(cellMatches[2][1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, "").toUpperCase();
            if (moduleFilter !== "ALL" && mod !== moduleFilter) continue;

            const msg = decodeHtml(cellMatches[1][1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
            const timeRaw = decodeHtml(cellMatches[3][1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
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
        }

        const payload = JSON.stringify({
          module: moduleFilter,
          source: "ref030.dstargateway.org",
          fetchedAt: Date.now(),
          entries,
        });
        const toCache = new Response(payload, {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "public, max-age=8",
          },
        });
        ctx.waitUntil(cache.put(cacheKey, toCache.clone()));
        return new Response(payload, {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json", "X-Cache": "MISS" },
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err instanceof Error ? err.message : "REF030 fetch failed", entries: [] }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const call = url.searchParams.get("call")?.trim().toUpperCase();
    if (!call || !CALLSIGN_RE.test(call)) {
      return new Response(JSON.stringify({ error: "Invalid or missing ?call=" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 1. Check Cloudflare Edge Cache first
    const cache = caches.default;
    const ver = await getQrzCacheVersion(env);
    const cacheKey = buildQrzCacheKey(call, ver);
    const cachedResponse = await cache.match(cacheKey);
    if (cachedResponse) {
      const data = await cachedResponse.text();
      return new Response(data, {
        status: cachedResponse.status,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
          "X-Cache": "HIT",
        },
      });
    }

    // 2. Cache miss -> Query QRZ XML API
    const result = await fetchQrzProfile(env, call, null);
    if (result.status !== 200) {
      return new Response(JSON.stringify({ call, error: result.error, image: null }), {
        status: result.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const payload = JSON.stringify(result.payload);

    const responseToCache = new Response(payload, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}`,
      },
    });

    // Store in Cloudflare Edge Cache asynchronously
    ctx.waitUntil(cache.put(cacheKey, responseToCache.clone()));

    return new Response(payload, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "X-Cache": "MISS",
      },
    });
  },
};
