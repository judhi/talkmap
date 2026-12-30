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

    const url = new URL(request.url);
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
