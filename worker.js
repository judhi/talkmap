const ALLOWED_ORIGIN = "https://judhi.github.io";
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
let cachedSessionKey = null;

async function getQrzSessionKey(env) {
  const loginUrl = `https://xmldata.qrz.com/xml/current/?username=${encodeURIComponent(env.QRZ_USER)}&password=${encodeURIComponent(env.QRZ_PASS)}&agent=TalkMapProxy1.0`;
  const res = await fetch(loginUrl);
  const xml = await res.text();
  const match = xml.match(/<Key>([^<]+)<\/Key>/);
  return match ? match[1] : null;
}

function extractTag(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return match ? match[1].trim() : null;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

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
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }
    if (origin && origin !== ALLOWED_ORIGIN) {
      return new Response("Forbidden", { status: 403 });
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
    if (!call) {
      return new Response(JSON.stringify({ error: "Missing ?call=" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 1. Check Cloudflare Edge Cache first
    const cache = caches.default;
    const cacheKey = new Request(`https://talkmap.judhi.workers.dev/?call=${encodeURIComponent(call)}`);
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
    if (!cachedSessionKey) {
      cachedSessionKey = await getQrzSessionKey(env);
    }

    let lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
    let xml = await (await fetch(lookupUrl)).text();

    if (xml.includes("<Error>Session Timeout") || xml.includes("<Error>Invalid session key")) {
      cachedSessionKey = await getQrzSessionKey(env);
      lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
      xml = await (await fetch(lookupUrl)).text();
    }

    const error = extractTag(xml, "Error");
    if (error) {
      return new Response(JSON.stringify({ call, error, image: null }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const payload = JSON.stringify({
      call: extractTag(xml, "call") || call,
      fname: extractTag(xml, "fname"),
      name: extractTag(xml, "name"),
      country: extractTag(xml, "country"),
      grid: extractTag(xml, "grid"),
      image: extractTag(xml, "image"),
    });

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
