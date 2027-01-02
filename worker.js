const ALLOWED_ORIGINS = new Set([
  "https://talkmap.net",
  "https://www.talkmap.net",
  "https://judhi.github.io",
]);
const PRIMARY_SITE_ORIGIN = "https://talkmap.net";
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

// Strictly internal: reads <email> from QRZ XML solely for sending verification codes.
// Never expose raw email addresses via any API response or log.
async function lookupQrzEmailForCall(env, call) {
  if (!env || !env.QRZ_USER || !env.QRZ_PASS) {
    return {
      ok: false,
      status: 503,
      error: "QRZ XML lookup credentials are not configured on this server (set QRZ_USER and QRZ_PASS).",
    };
  }
  if (!cachedSessionKey) {
    cachedSessionKey = await getQrzSessionKey(env);
  }
  if (!cachedSessionKey) {
    return { ok: false, status: 502, error: "QRZ XML authentication failed." };
  }

  let lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
  let xml = await (await fetch(lookupUrl)).text();

  if (xml.includes("<Error>Session Timeout") || xml.includes("<Error>Invalid session key")) {
    cachedSessionKey = await getQrzSessionKey(env);
    if (!cachedSessionKey) {
      return { ok: false, status: 502, error: "QRZ XML re-authentication failed." };
    }
    lookupUrl = `https://xmldata.qrz.com/xml/current/?s=${encodeURIComponent(cachedSessionKey)}&callsign=${encodeURIComponent(call)}`;
    xml = await (await fetch(lookupUrl)).text();
  }

  const err = extractTag(xml, "Error");
  if (err) {
    return { ok: false, status: 404, error: `QRZ lookup failed for ${call}. Check that the callsign exists on QRZ.com.` };
  }
  const email = String(extractTag(xml, "email") || "").trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      ok: false,
      status: 404,
      error: `No email address is publicly listed on QRZ.com for ${call}. Make sure your email is listed on QRZ or use an optional QRZ Logbook API key in Settings.`,
    };
  }
  return { ok: true, email };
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

function eqslBytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function eqslHexToBytes(hex) {
  const clean = String(hex || "");
  if (clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) return new Uint8Array(0);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function eqslRandomHex(byteLen) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return eqslBytesToHex(buf);
}

function eqslConstantTimeEqualHex(a, b) {
  const sa = String(a || "").toLowerCase();
  const sb = String(b || "").toLowerCase();
  if (!sa || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

async function eqslDerivePbkdf2Hash(secret, saltHex, iterations = EQSL_PBKDF2_ITERATIONS) {
  const enc = new TextEncoder();
  const saltBytes = eqslHexToBytes(saltHex);
  const keyMat = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret || "")),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
    keyMat,
    256
  );
  return eqslBytesToHex(new Uint8Array(bits));
}

function eqslGenerateSixDigitOtp() {
  const arr = new Uint32Array(1);
  const limit = 4294000000;
  let num = 0;
  do {
    crypto.getRandomValues(arr);
    num = arr[0];
  } while (num >= limit);
  return String(num % 1000000).padStart(6, "0");
}

function eqslMaskEmail(rawEmail) {
  const raw = String(rawEmail || "").trim();
  const at = raw.indexOf("@");
  if (at <= 0 || at === raw.length - 1) return "***";
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  const maskedLocal = `${local[0]}***`;
  const dot = domain.lastIndexOf(".");
  if (dot <= 0) {
    return `${maskedLocal}@${domain[0]}***`;
  }
  const host = domain.slice(0, dot);
  const tld = domain.slice(dot);
  return `${maskedLocal}@${host[0]}***${tld}`;
}

function readEqslBearerToken(request) {
  const auth = String(request.headers.get("Authorization") || "").trim();
  if (!/^Bearer\s+/i.test(auth)) return "";
  const tok = auth.replace(/^Bearer\s+/i, "").trim();
  return /^[0-9a-f]{64}$/i.test(tok) ? tok.toLowerCase() : "";
}

async function sendEqslVerificationEmail(env, { toEmail, callsign, code }) {
  const apiKey = String((env && env.RESEND_API_KEY) || "").trim();
  const fromEmail = String((env && env.EMAIL_FROM) || "").trim();
  if (!apiKey || !fromEmail) {
    return {
      ok: false,
      status: 503,
      error: "Email delivery is not configured on this server (set RESEND_API_KEY and EMAIL_FROM).",
    };
  }
  const subject = `TalkMap verification code for ${callsign}`;
  const text = [
    `Hello ${callsign},`,
    "",
    `Your TalkMap Event verification code is: ${code}`,
    "",
    "This code expires in 10 minutes. Enter it on TalkMap NCS Mode to verify your callsign and set your event passcode.",
    "",
    "If you did not request this code, you can safely ignore this email.",
  ].join("\n");

  let res;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [toEmail],
        subject,
        text,
      }),
    });
  } catch {
    return { ok: false, status: 502, error: "Could not reach the email delivery service." };
  }
  if (!res.ok) {
    let reason = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      const rawMsg = String((errJson && (errJson.message || errJson.error || errJson.name)) || "").trim();
      if (rawMsg) {
        reason = rawMsg
          .replace(apiKey, "[redacted]")
          .replace(toEmail, "[recipient]")
          .replace(fromEmail, "[sender]")
          .replace(new RegExp(code, "g"), "[code]")
          .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[email]")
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

async function createEqslSession(kv, ownerCallsign, passVersion) {
  const token = eqslRandomHex(32);
  const now = Date.now();
  const expiresAt = now + EQSL_SESSION_TTL_SEC * 1000;
  await kv.put(
    `eqsl:sess:${token}`,
    JSON.stringify({ ownerCallsign, passVersion, createdAt: now, expiresAt }),
    { expirationTtl: EQSL_SESSION_TTL_SEC }
  );
  return { token, expiresAt };
}

async function resolveEqslOwnerAuth(request, kv) {
  const rawAuth = String(request.headers.get("Authorization") || "").trim();
  if (rawAuth) {
    const token = readEqslBearerToken(request);
    if (!token) {
      return { ok: false, status: 401, error: "Invalid session token. Please sign in again." };
    }
    const sess = await kv.get(`eqsl:sess:${token}`, "json");
    if (!sess || !sess.ownerCallsign || (sess.expiresAt && Date.now() >= sess.expiresAt)) {
      await kv.delete(`eqsl:sess:${token}`);
      return { ok: false, status: 401, error: "Session expired. Please sign in again." };
    }
    const authRec = await kv.get(`eqsl:auth:${sess.ownerCallsign}`, "json");
    if (!authRec || authRec.passVersion !== sess.passVersion) {
      await kv.delete(`eqsl:sess:${token}`);
      return { ok: false, status: 401, error: "Session is no longer valid because the passcode was reset. Please sign in again." };
    }
    return { ok: true, ownerCallsign: sess.ownerCallsign, method: "session", token };
  }

  const apiKey = readLogbookKey(request);
  if (apiKey) {
    const check = await verifyEqslOwnerKey(apiKey);
    if (!check.ok) return check;
    return { ok: true, ownerCallsign: check.ownerCallsign, method: "qrz" };
  }

  return { ok: false, status: 401, error: "Please sign in with your verified passcode or connect a QRZ Logbook key in Settings." };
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

// --- Temporary 7-Day eQSL Card Issuer Helpers ---
const EQSL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EQSL_MAX_QSOS = 2000;
const EQSL_MAX_IMAGE_BYTES = 450 * 1024;

function stripEqslBaseCall(raw) {
  const parts = String(raw || "")
    .trim()
    .toUpperCase()
    .split("/")
    .map((p) => p.split("-")[0].trim())
    .filter(Boolean);
  if (!parts.length) return "";
  const nonGrid = parts.length > 1 ? parts.filter((p) => !/^[A-R]{2}[0-9]{2}([A-X]{2})?$/.test(p)) : parts;
  const pool = nonGrid.length ? nonGrid : parts;
  const best = pool.reduce((a, b) => (b.length > a.length ? b : a), "");
  return /^[A-Z0-9]{2,15}$/.test(best) ? best : "";
}

function normEqslPrefix(s) {
  return String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function parseSeqNum(comment) {
  const m = String(comment || "").match(/#(\d{1,5})\b/);
  return m ? Number(m[1]) : 0;
}

function verifyImageMagicBytes(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "image/webp";
  return null;
}

function decodeEqslDataUrl(dataUrl) {
  const raw = String(dataUrl || "").trim();
  const m = raw.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) {
    return { ok: false, status: 400, error: "Upload a valid PNG, JPG, or WebP image (SVG/HTML are blocked)." };
  }
  const declaredMime = m[1].toLowerCase();
  const b64 = m[2];
  if (b64.length > Math.ceil(EQSL_MAX_IMAGE_BYTES * 1.45)) {
    return { ok: false, status: 413, error: "Image exceeds the 450 KB limit. Please resize or compress it." };
  }
  let bin;
  try {
    bin = atob(b64);
  } catch {
    return { ok: false, status: 400, error: "Corrupted image upload." };
  }
  if (bin.length > EQSL_MAX_IMAGE_BYTES) {
    return { ok: false, status: 413, error: "Image exceeds the 450 KB limit." };
  }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const realMime = verifyImageMagicBytes(bytes);
  if (!realMime || realMime !== declaredMime) {
    return { ok: false, status: 400, error: "Uploaded file contents do not match a valid PNG, JPG, or WebP image." };
  }
  return { ok: true, mime: realMime, bytes };
}

const EQSL_URL_MAX_BYTES = 3 * 1024 * 1024;
const EQSL_CARD_STYLES = new Set(["photo", "globe", "world"]);
const EQSL_CARD_THEMES = new Set(["midnight", "ocean", "emerald", "teal", "classic", "light"]);
const EQSL_NCS_PHOTO_SHAPES = new Set(["none", "rounded", "circle"]);
function sanitizeEqslFontScale(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.max(0.8, Math.min(1.4, n)) * 100) / 100;
}
function sanitizeEqslHexColor(v) {
  const s = String(v || "").trim();
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toUpperCase() : "";
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function isBlockedWorkerLiteralIp(host) {
  const h = String(host || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    const parts = h.split(".").map(Number);
    if (parts.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (h.includes(":")) {
    if (h === "::" || h === "::1") return true;
    if (h.startsWith("::ffff:")) return isBlockedWorkerLiteralIp(h.slice(7));
    if (h.startsWith("fc") || h.startsWith("fd") || /^fe[89ab]/.test(h) || h.startsWith("ff")) return true;
  }
  return false;
}

function validateWorkerSafeImageUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || "").trim());
  } catch {
    return { ok: false, status: 400, error: "Enter a valid HTTPS image URL." };
  }
  if (u.protocol !== "https:") {
    return { ok: false, status: 400, error: "Only HTTPS image URLs are allowed." };
  }
  if (u.username || u.password) {
    return { ok: false, status: 400, error: "Image URLs must not contain embedded credentials." };
  }
  if (u.port && u.port !== "443") {
    return { ok: false, status: 400, error: "Only standard HTTPS port (443) URLs are allowed." };
  }
  if (isBlockedWorkerLiteralIp(u.hostname)) {
    return { ok: false, status: 400, error: "Private, local, or loopback image URLs are blocked." };
  }
  return { ok: true, url: u.toString() };
}

async function safeFetchRasterImageWorker(rawUrl) {
  let currentUrl = String(rawUrl || "").trim();
  for (let hop = 0; hop <= 3; hop++) {
    const check = validateWorkerSafeImageUrl(currentUrl);
    if (!check.ok) return check;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    let res;
    try {
      res = await fetch(check.url, {
        method: "GET",
        redirect: "manual",
        signal: ctrl.signal,
        headers: {
          Accept: "image/webp,image/png,image/jpeg;q=0.9,*/*;q=0.1",
          "User-Agent": "TalkMap-eQSL/1.0",
        },
      });
    } catch {
      clearTimeout(timer);
      return { ok: false, status: 502, error: "Could not fetch image URL (timed out or unreachable)." };
    }
    clearTimeout(timer);

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc || hop === 3) {
        return { ok: false, status: 400, error: "Image URL redirected too many times or had an invalid redirect." };
      }
      try {
        currentUrl = new URL(loc, check.url).toString();
      } catch {
        return { ok: false, status: 400, error: "Invalid redirect URL." };
      }
      continue;
    }

    if (!res.ok) {
      return { ok: false, status: 502, error: `Remote server returned HTTP ${res.status} for that image.` };
    }

    const ct = String(res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(ct)) {
      return { ok: false, status: 415, error: "URL must point directly to a PNG, JPG, or WebP image (SVG/HTML blocked)." };
    }
    const lenHdr = Number(res.headers.get("content-length") || 0);
    if (lenHdr > EQSL_URL_MAX_BYTES) {
      return { ok: false, status: 413, error: "Remote image exceeds the 3 MB download limit." };
    }

    const reader = res.body && res.body.getReader ? res.body.getReader() : null;
    let bytes;
    if (reader) {
      const parts = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > EQSL_URL_MAX_BYTES) {
            reader.cancel().catch(() => {});
            return { ok: false, status: 413, error: "Remote image exceeds the 3 MB download limit." };
          }
          parts.push(value);
        }
      } catch {
        return { ok: false, status: 502, error: "Failed while downloading remote image." };
      }
      bytes = new Uint8Array(total);
      let off = 0;
      for (const p of parts) {
        bytes.set(p, off);
        off += p.byteLength;
      }
    } else {
      const ab = await res.arrayBuffer();
      if (ab.byteLength > EQSL_URL_MAX_BYTES) {
        return { ok: false, status: 413, error: "Remote image exceeds the 3 MB download limit." };
      }
      bytes = new Uint8Array(ab);
    }

    const realMime = verifyImageMagicBytes(bytes);
    if (!realMime) {
      return { ok: false, status: 415, error: "Downloaded file is not a valid PNG, JPG, or WebP image." };
    }
    return {
      ok: true,
      mime: realMime,
      bytes,
      dataUrl: `data:${realMime};base64,${bytesToBase64(bytes)}`,
    };
  }
  return { ok: false, status: 400, error: "Could not load image URL." };
}

function normalizeEqslGrid(raw) {
  const g = String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!g) return "";
  if (/^[A-R]{2}[0-9]{2}([A-X]{2})?$/.test(g)) return g;
  if (g.length >= 6 && /^[A-R]{2}[0-9]{2}[A-X]{2}/.test(g)) return g.slice(0, 6);
  return "";
}

function eqslDedupKey(baseCall, band, mode, qsoDate, timeOn) {
  const b = String(band || "").trim().toLowerCase();
  const m = String(mode || "").trim().toUpperCase().split(":")[0];
  const hr = String(qsoDate || "").replace(/\D/g, "").slice(0, 8) + String(timeOn || "").replace(/\D/g, "").slice(0, 2);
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

const EQSL_DEFAULT_MAX_EVENTS = 5;
const EQSL_MAX_EVENTS_LIMIT = 50;

function sanitizeEqslEventId(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  if (!s || s.length > 40) return "";
  return s;
}

function normalizeEqslPerm(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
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
  if (!meta || typeof meta !== "object") return false;
  const exp = Number(meta.expiresAt) || 0;
  return exp <= 0 || nowMs < exp;
}

function eqslKvKey(kind, owner, eventId) {
  const id = sanitizeEqslEventId(eventId);
  if (!id || id === "default") return `eqsl:${kind}:${owner}`;
  return `eqsl:${kind}:${owner}:${id}`;
}

function eqslKvPutOpts(expiresAt, nowMs) {
  const exp = Number(expiresAt) || 0;
  if (exp <= 0) return undefined;
  return { expirationTtl: Math.max(60, Math.floor((exp - nowMs) / 1000)) };
}

async function getOwnerPermWorker(kv, callsign) {
  if (!callsign) return normalizeEqslPerm(null);
  const raw = await kv.get(`eqsl:perm:${callsign}`, "json");
  return normalizeEqslPerm(raw);
}

async function listOwnerActiveEventsWorker(kv, owner, nowMs) {
  const idxRaw = await kv.get(`eqsl:index:${owner}`, "json");
  const candidateIds = [];
  if (Array.isArray(idxRaw) && idxRaw.length > 0) {
    for (const entry of idxRaw) {
      const id = sanitizeEqslEventId(entry && entry.id);
      if (id && !candidateIds.includes(id)) candidateIds.push(id);
    }
  } else {
    candidateIds.push("default");
  }
  const metas = await Promise.all(
    candidateIds.map(async (id) => {
      const m = await kv.get(eqslKvKey("meta", owner, id), "json");
      if (!isEqslMetaActive(m, nowMs)) return null;
      return { ...m, eventId: sanitizeEqslEventId(m.eventId) || id };
    })
  );
  const active = metas.filter(Boolean);
  active.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  if (Array.isArray(idxRaw) && active.length !== idxRaw.length) {
    const nextIdx = active.map((m) => ({
      id: m.eventId || "default",
      eventName: m.eventName || "",
      eventCode: m.eventCode || "",
      createdAt: Number(m.createdAt) || 0,
      expiresAt: Number(m.expiresAt) || 0,
    }));
    if (nextIdx.length) {
      await kv.put(`eqsl:index:${owner}`, JSON.stringify(nextIdx));
    } else {
      await kv.delete(`eqsl:index:${owner}`);
    }
  }
  return active;
}

async function saveOwnerIndexWorker(kv, owner, activeMetas) {
  const nextIdx = (activeMetas || []).map((m) => ({
    id: sanitizeEqslEventId(m.eventId) || "default",
    eventName: m.eventName || "",
    eventCode: m.eventCode || "",
    createdAt: Number(m.createdAt) || 0,
    expiresAt: Number(m.expiresAt) || 0,
  }));
  if (nextIdx.length) {
    await kv.put(`eqsl:index:${owner}`, JSON.stringify(nextIdx));
  } else {
    await kv.delete(`eqsl:index:${owner}`);
  }
}

async function resolveOwnerEventWorker(kv, owner, requestedEventId, nowMs) {
  const cleanId = sanitizeEqslEventId(requestedEventId);
  if (cleanId) {
    const m = await kv.get(eqslKvKey("meta", owner, cleanId), "json");
    if (!isEqslMetaActive(m, nowMs)) return null;
    return { ...m, eventId: sanitizeEqslEventId(m.eventId) || cleanId };
  }
  const active = await listOwnerActiveEventsWorker(kv, owner, nowMs);
  return active.length ? active[0] : null;
}

function summarizeEqslEvents(metas) {
  return (metas || []).map((m) => ({
    eventId: sanitizeEqslEventId(m.eventId) || "default",
    eventName: m.eventName || "",
    eventCode: m.eventCode || "",
    startDate: m.startDate || "",
    stopDate: m.stopDate || "",
    createdAt: Number(m.createdAt) || 0,
    expiresAt: Number(m.expiresAt) || 0,
    noExpiry: Boolean(m.noExpiry || (Number(m.expiresAt) || 0) <= 0),
    qsoCount: Number(m.qsoCount) || 0,
    uniqueCallCount: Number(m.uniqueCallCount) || 0,
    prizesDrawn: Boolean(m.prizesDrawn),
  }));
}

function validateEqslDates(rawStart, rawStop, nowMs, allowNoExpiry) {
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const todayUtc = new Date(nowMs).toISOString().slice(0, 10);
  const startStr = rawStart ? String(rawStart).trim() : todayUtc;
  if (!dateRe.test(startStr)) {
    return { ok: false, error: "Start date must use YYYY-MM-DD format." };
  }
  if (allowNoExpiry) {
    return { ok: true, startDate: startStr, stopDate: "", expiresAt: 0, noExpiry: true };
  }
  const defaultStop = new Date(Date.parse(`${startStr}T00:00:00Z`) + 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const stopStr = rawStop ? String(rawStop).trim() : defaultStop;
  if (!dateRe.test(stopStr)) {
    return { ok: false, error: "Start and Stop dates must use YYYY-MM-DD format." };
  }
  const startMs = Date.parse(`${startStr}T00:00:00Z`);
  const stopMs = Date.parse(`${stopStr}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(stopMs)) {
    return { ok: false, error: "Invalid Start or Stop date." };
  }
  if (stopMs < startMs) {
    return { ok: false, error: "Stop date must be on or after Start date." };
  }
  const inclusiveDays = Math.round((stopMs - startMs) / (24 * 60 * 60 * 1000)) + 1;
  if (inclusiveDays > 7) {
    return { ok: false, error: "Event duration cannot exceed 7 days." };
  }
  const stopEndMs = stopMs + (24 * 60 * 60 * 1000 - 1);
  if (stopEndMs <= nowMs) {
    return { ok: false, error: "Stop date has already passed." };
  }
  const expiresAt = Math.min(stopEndMs, nowMs + EQSL_TTL_MS);
  return { ok: true, startDate: startStr, stopDate: stopStr, expiresAt, noExpiry: false };
}

function flattenEqslQsosByCall(byCall) {
  const list = [];
  const obj = byCall && typeof byCall === "object" ? byCall : {};
  for (const base of Object.keys(obj)) {
    const arr = Array.isArray(obj[base]) ? obj[base] : [];
    for (const q of arr) {
      if (q && typeof q === "object") list.push(q);
    }
  }
  list.sort((a, b) => (String(a.qso_date || "") + String(a.time_on || "")).localeCompare(String(b.qso_date || "") + String(b.time_on || "")));
  return list;
}

function sanitizeEqslQsos(rawList, prefixNorm) {
  const map = new Map();
  let duplicatesSkipped = 0;
  const src = Array.isArray(rawList) ? rawList : [];
  for (const r of src) {
    if (!r || typeof r !== "object") continue;
    const call = String(r.call || "").trim().toUpperCase().replace(/[^A-Z0-9/-]/g, "").slice(0, 18);
    const baseCall = stripEqslBaseCall(call);
    const comment = String(r.comment || "").replace(/[\r\n<>]+/g, " ").trim().slice(0, 200);
    if (!baseCall || !comment || !normEqslPrefix(comment).startsWith(prefixNorm)) continue;
    const qsoDate = String(r.qso_date || "").replace(/\D/g, "").slice(0, 8);
    const timeOn = String(r.time_on || "").replace(/\D/g, "").slice(0, 6);
    if (qsoDate.length !== 8 || timeOn.length < 4) continue;
    const explicitSeq = Number(r.seq) > 0 ? Math.floor(Number(r.seq)) : parseSeqNum(comment);
    const rawTgDigits = String(r.tg ?? "").replace(/\D/g, "").slice(0, 7);
    const tgVal = (rawTgDigits && Number(rawTgDigits) > 0) ? String(Number(rawTgDigits)) : "";
    const item = {
      call,
      baseCall,
      seq: explicitSeq > 0 ? explicitSeq : 0,
      name: String(r.name || "").replace(/[\r\n<>]+/g, " ").trim().slice(0, 60),
      qso_date: qsoDate,
      time_on: timeOn.slice(0, 4),
      band: String(r.band || "").trim().slice(0, 12),
      mode: String(r.mode || "").trim().toUpperCase().slice(0, 16),
      submode: String(r.submode || "").trim().toUpperCase().slice(0, 16),
      tg: tgVal,
      freq: String(r.freq || "").replace(/[^0-9.]/g, "").slice(0, 14),
      rst_sent: String(r.rst_sent || "59").trim().slice(0, 8),
      rst_rcvd: String(r.rst_rcvd || "59").trim().slice(0, 8),
      gridsquare: String(r.gridsquare || "").trim().toUpperCase().slice(0, 8),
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
      seq: String(seqNum).padStart(3, "0"),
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

function randomIntUnbiased(maxExclusive) {
  if (maxExclusive <= 1) return 0;
  const range = 0x100000000;
  const limit = range - (range % maxExclusive);
  const buf = new Uint32Array(1);
  let val;
  do {
    crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % maxExclusive;
}

function runEqslPrizeDraw(qsosByCall, requestedCount) {
  const uniqueKeys = Object.keys(qsosByCall || {});
  if (!uniqueKeys.length) {
    return { ok: false, error: "No eligible stations in this event." };
  }
  const n = Math.floor(Number(requestedCount) || 0);
  if (n < 1 || n > uniqueKeys.length) {
    return {
      ok: false,
      error: `Choose between 1 and ${uniqueKeys.length} prize${uniqueKeys.length === 1 ? "" : "s"}.`,
    };
  }
  const pool = uniqueKeys.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = randomIntUnbiased(i + 1);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  const picked = pool.slice(0, n);
  const winners = [];
  const byCall = {};
  for (let i = 0; i < picked.length; i++) {
    const base = picked[i];
    const serial = String(i + 1).padStart(3, "0");
    const firstQso = (qsosByCall[base] && qsosByCall[base][0]) || {};
    winners.push({
      serial,
      call: firstQso.call || base,
      baseCall: base,
      seq: firstQso.seq || "",
      qso_date: firstQso.qso_date || "",
      time_on: firstQso.time_on || "",
    });
    byCall[base] = serial;
  }
  return {
    ok: true,
    prizes: { total: n, drawnAt: Date.now(), winners, byCall },
  };
}

async function verifyEqslOwnerKey(apiKey) {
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
    return {
      ok: false,
      status: st === "AUTH" ? 401 : 400,
      error: formatQrzError(upstream.kv, upstream.status, "QRZ Logbook key verification failed."),
    };
  }
  const owner = stripEqslBaseCall(upstream.kv.CALLSIGN || upstream.kv.CALL || upstream.kv.OWNER || "");
  if (!owner) {
    return { ok: false, status: 400, error: "Could not determine owner callsign from QRZ Logbook status." };
  }
  return { ok: true, ownerCallsign: owner };
}

function parseAdifRecords(adifRaw) {
  let raw = String(adifRaw || "");
  if (!raw.trim()) return [];
  if (!/<[a-z0-9_]+:\d+/i.test(raw) && /%3c/i.test(raw)) {
    try {
      raw = decodeURIComponent(raw.replace(/\+/g, " "));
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
        qso_date: rec.qso_date || "",
        time_on: rec.time_on || "",
        band: rec.band || "",
        mode: rec.mode || "",
        submode: rec.submode || "",
        freq: rec.freq || "",
        comment: rec.comment || rec.comments || rec.note || rec.notes || "",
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
    adifField("COMMENT", String(qso.comment || "").replace(/\s*(?:\u00C2\u00B7|\u00B7)\s*/g, " - ").trim().slice(0, 200)),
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
    const allowOrigin = origin && ALLOWED_ORIGINS.has(origin) ? origin : PRIMARY_SITE_ORIGIN;
    const corsHeaders = {
      "Access-Control-Allow-Origin": allowOrigin,
      "Vary": "Origin",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, X-QRZ-Logbook-Key, Authorization, X-Admin-Key, X-TalkMap-Call, X-TalkMap-Mode, X-TalkMap-Vid",
    };

    const USAGE_HEADER_CALL_RE = /^(?=.*[A-Z])(?=.*\d)[A-Z0-9/]{3,15}$/;
    const USAGE_VID_RE = /^[A-Za-z0-9_-]{8,40}$/;
    const USAGE_PAGES = new Set(["main", "ncs", "qsl"]);
    const USAGE_DEDUP_WINDOW_MS = 60 * 60 * 1000; // 1 hour per callsign+mode (KV)
    const VISITOR_DEDUP_WINDOW_MS = 15 * 60 * 1000; // 15 min per isolate per visitor+page+identType

    const computeDailyIpHash = async (rawIp) => {
      const salt = String(env.VISITOR_HASH_SALT || env.ADMIN_CACHE_KEY || "talkmap-visitor-salt-v1");
      const utcDay = new Date().toISOString().slice(0, 10);
      const data = new TextEncoder().encode(`${salt}:${utcDay}:${String(rawIp || "anon").slice(0, 64)}`);
      const digest = await crypto.subtle.digest("SHA-256", data);
      const bytes = new Uint8Array(digest);
      let hex = "";
      for (let i = 0; i < 8; i++) hex += bytes[i].toString(16).padStart(2, "0");
      return hex; // 16 hex chars, never stores raw IP
    };

    const resolveVisitorIdentity = async (rawVid) => {
      const rawIp = request.headers.get("CF-Connecting-IP") || "anon";
      const ipHash = await computeDailyIpHash(rawIp);
      const cleanVid = String(rawVid || "").trim();
      const hasToken = USAGE_VID_RE.test(cleanVid);
      const visitorKey = hasToken ? `t:${cleanVid}` : `i:${ipHash}`;
      const cfCountry = String((request.cf && request.cf.country) || request.headers.get("CF-IPCountry") || "").trim().toUpperCase();
      const country = /^[A-Z]{2}$/.test(cfCountry) && cfCountry !== "T1" ? cfCountry : "XX";
      return { visitorKey, ipHash, country, hasToken };
    };

    const writeVisitorDataPoint = ({ visitorKey, ipHash, page, country, callsign }) => {
      if (!env.TALKMAP_ANALYTICS || typeof env.TALKMAP_ANALYTICS.writeDataPoint !== "function") {
        return { written: false, reason: "unbound" };
      }
      const cleanPage = USAGE_PAGES.has(page) ? page : "main";
      const cleanCall = USAGE_HEADER_CALL_RE.test(String(callsign || "")) ? String(callsign).toUpperCase() : "";
      const identType = cleanCall ? "callsign" : "anon";
      const now = Date.now();
      globalThis.__tmVisitorSeen = globalThis.__tmVisitorSeen || new Map();
      const seen = globalThis.__tmVisitorSeen;
      const dedupKey = `${visitorKey}|${cleanPage}|${identType}`;
      const last = seen.get(dedupKey) || 0;
      if (now - last < VISITOR_DEDUP_WINDOW_MS) {
        return { written: false, skipped: true };
      }
      if (seen.size > 4000) seen.clear();
      seen.set(dedupKey, now);
      try {
        env.TALKMAP_ANALYTICS.writeDataPoint({
          indexes: [visitorKey.slice(0, 96)],
          blobs: [visitorKey, cleanPage, country || "XX", identType, ipHash || "", cleanCall],
          doubles: [1],
        });
        return { written: true };
      } catch {
        return { written: false, reason: "write_error" };
      }
    };

    // Passive callsign & visitor usage tracker from query headers (deduped in-memory per isolate, non-blocking)
    const trackUsageFromHeaders = () => {
      try {
        if (request.method === "OPTIONS") return;
        const p = url.pathname;
        if (p.startsWith("/admin/") || p === "/usage/ping") return;
        const rawCall = String(request.headers.get("X-TalkMap-Call") || "").trim().toUpperCase();
        const validCall = USAGE_HEADER_CALL_RE.test(rawCall) ? rawCall : "";
        const rawVid = String(request.headers.get("X-TalkMap-Vid") || "").trim();
        const rawMode = String(request.headers.get("X-TalkMap-Mode") || "").trim().toLowerCase();
        const page = USAGE_PAGES.has(rawMode) ? rawMode : (p.startsWith("/eqsl/") ? "qsl" : "main");

        // Zero-KV visitor analytics point from passive header traffic
        if (env.TALKMAP_ANALYTICS && (USAGE_VID_RE.test(rawVid) || validCall)) {
          const vTask = (async () => {
            const ident = await resolveVisitorIdentity(rawVid);
            writeVisitorDataPoint({ ...ident, page, callsign: validCall });
          })().catch(() => {});
          if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(vTask);
        }

        if (!env.TALKMAP_EQSL || !validCall || page === "qsl") return;
        const mode = page === "ncs" ? "ncs" : "main";
        const memKey = `${validCall}|${mode}`;
        const now = Date.now();
        globalThis.__tmUsageHdrSeen = globalThis.__tmUsageHdrSeen || new Map();
        const seen = globalThis.__tmUsageHdrSeen;
        const last = seen.get(memKey) || 0;
        if (now - last < USAGE_DEDUP_WINDOW_MS) return;
        if (seen.size > 1000) seen.clear();
        seen.set(memKey, now);
        const kv = env.TALKMAP_EQSL;
        const task = (async () => {
          const kvKey = `usage:call:${rawCall}`;
          const prev = await kv.get(kvKey, "json");
          const t = Date.now();
          if (prev) {
            const modeLast = mode === "ncs" ? prev.ncsLastAccessed : prev.mainLastAccessed;
            if (modeLast && t - modeLast < USAGE_DEDUP_WINDOW_MS) return;
          }
          const rec = prev
            ? {
                callsign: rawCall,
                firstSeen: prev.firstSeen || t,
                lastAccessed: t,
                lastMode: mode,
                operator: prev.operator || "",
                mainLastAccessed: mode === "main" ? t : (prev.mainLastAccessed || 0),
                ncsLastAccessed: mode === "ncs" ? t : (prev.ncsLastAccessed || 0),
                mainHits: (prev.mainHits || 0) + (mode === "main" ? 1 : 0),
                ncsHits: (prev.ncsHits || 0) + (mode === "ncs" ? 1 : 0),
                totalHits: (prev.totalHits || 0) + 1,
              }
            : {
                callsign: rawCall,
                firstSeen: t,
                lastAccessed: t,
                lastMode: mode,
                operator: "",
                mainLastAccessed: mode === "main" ? t : 0,
                ncsLastAccessed: mode === "ncs" ? t : 0,
                mainHits: mode === "main" ? 1 : 0,
                ncsHits: mode === "ncs" ? 1 : 0,
                totalHits: 1,
              };
          await kv.put(kvKey, JSON.stringify(rec), { metadata: rec });
        })().catch(() => {});
        if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(task);
      } catch {}
    };

    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return new Response("Forbidden", { status: 403 });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }
    trackUsageFromHeaders();

    // --- Short Redirect: /event/:call[/:eventId] -> https://talkmap.net/qsl/?event=:call[&id=:eventId] ---
    const eventRedirectMatch = url.pathname.match(/^\/event\/([A-Za-z0-9]{2,15})(?:\/([A-Za-z0-9-]{1,40}))?\/?$/);
    if (eventRedirectMatch && request.method === "GET") {
      const targetCall = eventRedirectMatch[1].toUpperCase();
      const targetId = sanitizeEqslEventId(eventRedirectMatch[2] || "");
      const qs = targetId && targetId !== "default"
        ? `?event=${encodeURIComponent(targetCall)}&id=${encodeURIComponent(targetId)}`
        : `?event=${encodeURIComponent(targetCall)}`;
      return Response.redirect(`${PRIMARY_SITE_ORIGIN}/qsl/${qs}`, 302);
    }

    // --- Usage Telemetry & Owner Admin Console API (Cloudflare KV: TALKMAP_EQSL) ---
    if (url.pathname === "/usage/ping" || url.pathname.startsWith("/admin/usage")) {
      const USAGE_CALL_RE = /^(?=.*[A-Z])(?=.*\d)[A-Z0-9/]{3,15}$/;
      const USAGE_DEL_RE = /^[A-Z0-9/]{2,15}$/;
      const USAGE_MODES = new Set(["main", "ncs"]);
      const USAGE_DEDUP_MS = USAGE_DEDUP_WINDOW_MS;
      const ADMIN_SESSION_TTL_SEC = 86400;
      const ADMIN_LOCKOUT_SEC = 900;
      const ADMIN_MAX_FAILS = 5;
      const jsonHdr = {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      };
      const outJson = (obj, status = 200) =>
        new Response(JSON.stringify(obj), { status, headers: jsonHdr });

      const kv = env.TALKMAP_EQSL;
      if (!kv) {
        return outJson(
          { ok: false, error: "Usage storage is not configured (bind TALKMAP_EQSL KV namespace in wrangler.jsonc)." },
          503
        );
      }

      const clientKey = String(request.headers.get("CF-Connecting-IP") || "anon").slice(0, 64);

      const getAdminMode = async () => {
        if (String(env.ADMIN_CACHE_KEY || "").trim()) return "env_key";
        const saved = await kv.get("admin:auth", "json");
        if (saved && saved.saltHex && saved.hashHex) return "password";
        return "setup_required";
      };

      const resolveAdminAuth = async () => {
        const expectedEnvKey = String(env.ADMIN_CACHE_KEY || "").trim();
        const rawAuth = String(request.headers.get("Authorization") || "").trim();
        const bearer = /^Bearer\s+/i.test(rawAuth) ? rawAuth.replace(/^Bearer\s+/i, "").trim() : "";
        const xKey = String(request.headers.get("X-Admin-Key") || "").trim();

        if (bearer && /^[0-9a-f]{64}$/i.test(bearer)) {
          const tok = bearer.toLowerCase();
          const sess = await kv.get(`admin:sess:${tok}`, "json");
          if (sess && sess.expiresAt && Date.now() < sess.expiresAt) {
            return { ok: true, method: sess.method || "session", token: tok };
          }
          if (sess) await kv.delete(`admin:sess:${tok}`);
        }
        const directKey = bearer || xKey;
        if (expectedEnvKey && directKey && (await verifyAdminKey(directKey, expectedEnvKey))) {
          return { ok: true, method: "env_key", token: "" };
        }
        return { ok: false, status: 401, error: "Admin sign-in required." };
      };

      if (url.pathname === "/usage/ping" && request.method === "POST") {
        // Lightweight per-isolate rate limit
        const rlNow = Date.now();
        globalThis.__tmUsageRl = globalThis.__tmUsageRl || new Map();
        const rlMap = globalThis.__tmUsageRl;
        const rlCur = rlMap.get(clientKey);
        if (!rlCur || rlNow - rlCur.windowStart >= 60000) {
          if (rlMap.size > 500) rlMap.clear();
          rlMap.set(clientKey, { count: 1, windowStart: rlNow });
        } else {
          if (rlCur.count >= 20) return outJson({ ok: false, error: "Too many requests" }, 429);
          rlCur.count++;
        }

        let body = {};
        try {
          const parsed = await request.json();
          if (parsed && typeof parsed === "object") body = parsed;
        } catch {
          return outJson({ ok: false, error: "Invalid JSON body." }, 400);
        }

        const rawPage = String(body.page || body.mode || "").trim().toLowerCase();
        if (!USAGE_PAGES.has(rawPage)) {
          return outJson({ ok: false, error: "Invalid page or mode." }, 400);
        }
        const callsign = String(body.callsign || "").trim().toUpperCase();
        const hasValidCall = USAGE_CALL_RE.test(callsign);
        if (callsign && !hasValidCall) {
          return outJson({ ok: false, error: "Invalid callsign." }, 400);
        }
        const operator = String(body.operator || "").toUpperCase().replace(/[^A-Z0-9/ -]/g, "").trim().slice(0, 20);
        const rawVid = String(body.visitorId || request.headers.get("X-TalkMap-Vid") || "").trim();

        // 1. Always write fire-and-forget visitor datapoint to Analytics Engine (ZERO KV writes)
        const ident = await resolveVisitorIdentity(rawVid);
        const aeRes = writeVisitorDataPoint({
          ...ident,
          page: rawPage,
          callsign: hasValidCall ? callsign : "",
        });

        // 2. If a valid callsign is present on Main/NCS, preserve existing KV callsign tracking (1h dedup)
        if (!hasValidCall || !USAGE_MODES.has(rawPage)) {
          return outJson({ ok: true, visitorTracked: Boolean(aeRes.written), skipped: Boolean(aeRes.skipped) });
        }

        const key = `usage:call:${callsign}`;
        const prev = await kv.get(key, "json");
        const now = Date.now();
        if (prev) {
          const modeLast = rawPage === "ncs" ? prev.ncsLastAccessed : prev.mainLastAccessed;
          const sameOp = !operator || operator === (prev.operator || "");
          if (modeLast && now - modeLast < USAGE_DEDUP_MS && sameOp) {
            return outJson({ ok: true, skipped: true, visitorTracked: Boolean(aeRes.written) });
          }
        }
        const rec = prev
          ? {
              callsign,
              firstSeen: prev.firstSeen || now,
              lastAccessed: now,
              lastMode: rawPage,
              operator: rawPage === "ncs" && operator ? operator : (prev.operator || operator || ""),
              mainLastAccessed: rawPage === "main" ? now : (prev.mainLastAccessed || 0),
              ncsLastAccessed: rawPage === "ncs" ? now : (prev.ncsLastAccessed || 0),
              mainHits: (prev.mainHits || 0) + (rawPage === "main" ? 1 : 0),
              ncsHits: (prev.ncsHits || 0) + (rawPage === "ncs" ? 1 : 0),
              totalHits: (prev.totalHits || 0) + 1,
            }
          : {
              callsign,
              firstSeen: now,
              lastAccessed: now,
              lastMode: rawPage,
              operator: operator || "",
              mainLastAccessed: rawPage === "main" ? now : 0,
              ncsLastAccessed: rawPage === "ncs" ? now : 0,
              mainHits: rawPage === "main" ? 1 : 0,
              ncsHits: rawPage === "ncs" ? 1 : 0,
              totalHits: 1,
            };
        await kv.put(key, JSON.stringify(rec), { metadata: rec });
        return outJson({ ok: true, visitorTracked: Boolean(aeRes.written) });
      }

      if (url.pathname === "/admin/usage/status" && request.method === "GET") {
        const mode = await getAdminMode();
        return outJson({ ok: true, mode, configured: mode !== "setup_required" });
      }

      if (url.pathname === "/admin/usage/setup" && request.method === "POST") {
        const lockKey = `admin:lock:${clientKey}`;
        const lockRec = await kv.get(lockKey, "json");
        if (lockRec && lockRec.lockUntil && Date.now() < lockRec.lockUntil) {
          return outJson({ ok: false, error: "Too many attempts. Try again in 15 minutes." }, 429);
        }
        const recordSetupFail = async () => {
          const nextFails = (lockRec && Number(lockRec.count)) ? Number(lockRec.count) + 1 : 1;
          const nextLock = nextFails >= ADMIN_MAX_FAILS
            ? { count: 0, lockUntil: Date.now() + ADMIN_LOCKOUT_SEC * 1000 }
            : { count: nextFails, lockUntil: 0 };
          await kv.put(lockKey, JSON.stringify(nextLock), { expirationTtl: ADMIN_LOCKOUT_SEC });
        };
        const mode = await getAdminMode();
        if (mode === "env_key") {
          await recordSetupFail();
          return outJson({ ok: false, error: "Admin access is already configured via ADMIN_CACHE_KEY." }, 409);
        }
        if (mode === "password") {
          await recordSetupFail();
          return outJson({ ok: false, error: "Admin password has already been claimed." }, 409);
        }
        let body = {};
        try {
          body = (await request.json()) || {};
        } catch {
          await recordSetupFail();
          return outJson({ ok: false, error: "Invalid JSON body." }, 400);
        }
        const password = String(body.password || "");
        if (password.length < 10 || password.length > 128) {
          await recordSetupFail();
          return outJson({ ok: false, error: "Choose an admin password between 10 and 128 characters." }, 400);
        }
        if (lockRec) await kv.delete(lockKey);
        const saltHex = eqslRandomHex(16);
        const hashHex = await eqslDerivePbkdf2Hash(password, saltHex, EQSL_PBKDF2_ITERATIONS);
        await kv.put(
          "admin:auth",
          JSON.stringify({ saltHex, hashHex, iterations: EQSL_PBKDF2_ITERATIONS, createdAt: Date.now() })
        );
        const token = eqslRandomHex(32);
        const expiresAt = Date.now() + ADMIN_SESSION_TTL_SEC * 1000;
        await kv.put(
          `admin:sess:${token}`,
          JSON.stringify({ method: "password", expiresAt }),
          { expirationTtl: ADMIN_SESSION_TTL_SEC }
        );
        return outJson({ ok: true, token, expiresAt, method: "password" });
      }

      if (url.pathname === "/admin/usage/login" && request.method === "POST") {
        const lockKey = `admin:lock:${clientKey}`;
        const lockRec = await kv.get(lockKey, "json");
        if (lockRec && lockRec.lockUntil && Date.now() < lockRec.lockUntil) {
          return outJson({ ok: false, error: "Too many failed attempts. Try again in 15 minutes." }, 429);
        }
        const mode = await getAdminMode();
        if (mode === "setup_required") {
          return outJson({ ok: false, error: "Set up an admin password first." }, 409);
        }
        let body = {};
        try {
          body = (await request.json()) || {};
        } catch {
          return outJson({ ok: false, error: "Invalid JSON body." }, 400);
        }
        const rawSecret = String(body.secret ?? body.password ?? "");
        if (!rawSecret.trim()) {
          return outJson({ ok: false, error: "Enter your admin key or password." }, 400);
        }
        let valid = false;
        if (mode === "env_key") {
          valid = await verifyAdminKey(rawSecret.trim(), String(env.ADMIN_CACHE_KEY || "").trim());
        } else {
          const cred = await kv.get("admin:auth", "json");
          if (cred && cred.saltHex && cred.hashHex) {
            const derived = await eqslDerivePbkdf2Hash(
              rawSecret,
              cred.saltHex,
              Number(cred.iterations) || EQSL_PBKDF2_ITERATIONS
            );
            valid = eqslConstantTimeEqualHex(derived, cred.hashHex);
          }
        }
        if (!valid) {
          const nextFails = (lockRec && Number(lockRec.count)) ? Number(lockRec.count) + 1 : 1;
          const nextLock = nextFails >= ADMIN_MAX_FAILS
            ? { count: 0, lockUntil: Date.now() + ADMIN_LOCKOUT_SEC * 1000 }
            : { count: nextFails, lockUntil: 0 };
          await kv.put(lockKey, JSON.stringify(nextLock), { expirationTtl: ADMIN_LOCKOUT_SEC });
          return outJson({ ok: false, error: "Invalid admin credentials." }, 401);
        }
        if (lockRec) await kv.delete(lockKey);
        const token = eqslRandomHex(32);
        const expiresAt = Date.now() + ADMIN_SESSION_TTL_SEC * 1000;
        await kv.put(
          `admin:sess:${token}`,
          JSON.stringify({ method: mode, expiresAt }),
          { expirationTtl: ADMIN_SESSION_TTL_SEC }
        );
        return outJson({ ok: true, token, expiresAt, method: mode });
      }

      if (url.pathname === "/admin/usage/logout" && request.method === "POST") {
        const rawAuth = String(request.headers.get("Authorization") || "").trim();
        const bearer = /^Bearer\s+/i.test(rawAuth) ? rawAuth.replace(/^Bearer\s+/i, "").trim().toLowerCase() : "";
        if (bearer && /^[0-9a-f]{64}$/.test(bearer)) {
          await kv.delete(`admin:sess:${bearer}`);
        }
        return outJson({ ok: true });
      }

      if (url.pathname === "/admin/usage" && request.method === "GET") {
        const auth = await resolveAdminAuth();
        if (!auth.ok) return outJson({ ok: false, error: auth.error }, auth.status);

        const users = [];
        let cursor = undefined;
        for (let page = 0; page < 5; page++) {
          const listed = await kv.list({ prefix: "usage:call:", limit: 1000, ...(cursor ? { cursor } : {}) });
          for (const k of listed.keys || []) {
            if (k.metadata && k.metadata.callsign) {
              users.push(k.metadata);
            } else {
              const fallback = await kv.get(k.name, "json");
              if (fallback && fallback.callsign) users.push(fallback);
            }
          }
          if (listed.list_complete || !listed.cursor) break;
          cursor = listed.cursor;
        }
        const permMap = new Map();
        let permCursor = undefined;
        for (let page = 0; page < 3; page++) {
          const listedP = await kv.list({ prefix: "eqsl:perm:", limit: 1000, ...(permCursor ? { cursor: permCursor } : {}) });
          for (const k of listedP.keys || []) {
            const callKey = k.name.slice("eqsl:perm:".length).toUpperCase();
            if (!callKey) continue;
            const pVal = await kv.get(k.name, "json");
            const norm = normalizeEqslPerm(pVal);
            if (norm.multiEvent || norm.noExpiry) {
              permMap.set(callKey, norm);
            }
          }
          if (listedP.list_complete || !listedP.cursor) break;
          permCursor = listedP.cursor;
        }
        const enrichedUsers = users.map((u) => {
          const base = stripEqslBaseCall(u.callsign);
          const perm = permMap.get(String(u.callsign || "").toUpperCase()) || permMap.get(base) || normalizeEqslPerm(null);
          return { ...u, perm };
        });
        enrichedUsers.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
        const vipPerms = Array.from(permMap.entries())
          .map(([callsign, perm]) => ({ callsign, ...perm }))
          .sort((a, b) => a.callsign.localeCompare(b.callsign));
        const now = Date.now();
        const dayMs = 24 * 60 * 60 * 1000;
        let active24h = 0;
        let active7d = 0;
        let mainUsers = 0;
        let ncsUsers = 0;
        for (const u of enrichedUsers) {
          if (now - (u.lastAccessed || 0) <= dayMs) active24h++;
          if (now - (u.lastAccessed || 0) <= 7 * dayMs) active7d++;
          if ((u.mainHits || 0) > 0) mainUsers++;
          if ((u.ncsHits || 0) > 0) ncsUsers++;
        }
        return outJson({
          ok: true,
          storage: "kv",
          totalCallsigns: enrichedUsers.length,
          active24h,
          active7d,
          mainUsers,
          ncsUsers,
          users: enrichedUsers,
          vipPerms,
          defaultMaxEvents: EQSL_DEFAULT_MAX_EVENTS,
        });
      }

      if (url.pathname === "/admin/usage/visitors" && request.method === "GET") {
        const auth = await resolveAdminAuth();
        if (!auth.ok) return outJson({ ok: false, error: auth.error }, auth.status);

        const rawWin = String(url.searchParams.get("window") || "7d").trim().toLowerCase();
        const winKey = rawWin === "24h" || rawWin === "30d" ? rawWin : "7d";
        const forceFresh = url.searchParams.get("fresh") === "1";
        const accountId = String(env.CF_ACCOUNT_ID || "").trim();
        const apiToken = String(env.CF_ANALYTICS_TOKEN || "").trim();
        const dataset = String(env.CF_ANALYTICS_DATASET || "talkmap_visitors").replace(/[^A-Za-z0-9_]/g, "") || "talkmap_visitors";

        const emptyPayload = (extra) => ({
          ok: true,
          storage: "analytics_engine",
          dataset,
          window: winKey,
          summary: {
            unique24h: 0,
            unique7d: 0,
            unique30d: 0,
            networks24h: 0,
            networks7d: 0,
            networks30d: 0,
          },
          ratio: { total: 0, configured: 0, anonymous: 0, networks: 0 },
          pages: [
            { page: "main", visitors: 0, configured: 0, anonymous: 0, beacons: 0 },
            { page: "ncs", visitors: 0, configured: 0, anonymous: 0, beacons: 0 },
            { page: "qsl", visitors: 0, configured: 0, anonymous: 0, beacons: 0 },
          ],
          countries: [],
          generatedAt: Date.now(),
          ...extra,
        });

        if (!accountId || !apiToken) {
          return outJson(emptyPayload({
            configured: false,
            writeEnabled: Boolean(env.TALKMAP_ANALYTICS),
            reason: "missing_credentials",
          }));
        }

        // 60-second in-memory cache per window to minimize SQL API calls
        globalThis.__tmAeQueryCache = globalThis.__tmAeQueryCache || new Map();
        const aeCache = globalThis.__tmAeQueryCache;
        const cached = !forceFresh ? aeCache.get(winKey) : null;
        if (cached && Date.now() - cached.ts < 60 * 1000) {
          return outJson({ ...cached.payload, cached: true });
        }

        const intervalSql = winKey === "24h"
          ? "INTERVAL '24' HOUR"
          : (winKey === "30d" ? "INTERVAL '30' DAY" : "INTERVAL '7' DAY");

        const sqlEndpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/analytics_engine/sql`;
        const runSql = async (sql) => {
          const resp = await fetch(sqlEndpoint, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiToken}`,
              "Content-Type": "text/plain; charset=utf-8",
            },
            body: sql,
          });
          const text = await resp.text();
          if (!resp.ok) {
            const err = new Error(text.slice(0, 240) || `HTTP ${resp.status}`);
            err.status = resp.status;
            err.rawText = text;
            throw err;
          }
          try {
            const parsed = JSON.parse(text);
            return Array.isArray(parsed.data) ? parsed.data : [];
          } catch {
            return [];
          }
        };

        try {
          const [r24, r7, r30, rWinConf, rPagesAll, rPagesConf, rCountries] = await Promise.all([
            runSql(`SELECT COUNT(DISTINCT blob1) AS visitors, COUNT(DISTINCT blob5) AS networks FROM ${dataset} WHERE timestamp >= NOW() - INTERVAL '24' HOUR FORMAT JSON`),
            runSql(`SELECT COUNT(DISTINCT blob1) AS visitors, COUNT(DISTINCT blob5) AS networks FROM ${dataset} WHERE timestamp >= NOW() - INTERVAL '7' DAY FORMAT JSON`),
            runSql(`SELECT COUNT(DISTINCT blob1) AS visitors, COUNT(DISTINCT blob5) AS networks FROM ${dataset} WHERE timestamp >= NOW() - INTERVAL '30' DAY FORMAT JSON`),
            runSql(`SELECT COUNT(DISTINCT blob1) AS configured FROM ${dataset} WHERE timestamp >= NOW() - ${intervalSql} AND blob4 = 'callsign' FORMAT JSON`),
            runSql(`SELECT blob2 AS page, COUNT(DISTINCT blob1) AS visitors, SUM(double1) AS beacons FROM ${dataset} WHERE timestamp >= NOW() - ${intervalSql} GROUP BY page FORMAT JSON`),
            runSql(`SELECT blob2 AS page, COUNT(DISTINCT blob1) AS configured FROM ${dataset} WHERE timestamp >= NOW() - ${intervalSql} AND blob4 = 'callsign' GROUP BY page FORMAT JSON`),
            runSql(`SELECT blob3 AS country, COUNT(DISTINCT blob1) AS visitors, COUNT(DISTINCT blob5) AS networks FROM ${dataset} WHERE timestamp >= NOW() - ${intervalSql} GROUP BY country ORDER BY visitors DESC LIMIT 12 FORMAT JSON`),
          ]);

          const row0 = (arr) => (Array.isArray(arr) && arr[0]) ? arr[0] : {};
          const n = (v) => Math.max(0, Math.round(Number(v) || 0));

          const s24 = row0(r24);
          const s7 = row0(r7);
          const s30 = row0(r30);
          const summary = {
            unique24h: n(s24.visitors),
            unique7d: n(s7.visitors),
            unique30d: n(s30.visitors),
            networks24h: n(s24.networks),
            networks7d: n(s7.networks),
            networks30d: n(s30.networks),
          };

          const winTotals = winKey === "24h"
            ? { total: summary.unique24h, networks: summary.networks24h }
            : (winKey === "30d"
              ? { total: summary.unique30d, networks: summary.networks30d }
              : { total: summary.unique7d, networks: summary.networks7d });
          const winConfigured = Math.min(winTotals.total, n(row0(rWinConf).configured));
          const ratio = {
            total: winTotals.total,
            configured: winConfigured,
            anonymous: Math.max(0, winTotals.total - winConfigured),
            networks: winTotals.networks,
          };

          const pageConfMap = new Map();
          for (const row of rPagesConf) {
            pageConfMap.set(String(row.page || "").toLowerCase(), n(row.configured));
          }
          const pageAllMap = new Map();
          for (const row of rPagesAll) {
            const pKey = String(row.page || "").toLowerCase();
            pageAllMap.set(pKey, { visitors: n(row.visitors), beacons: n(row.beacons) });
          }
          const pages = ["main", "ncs", "qsl"].map((pKey) => {
            const item = pageAllMap.get(pKey) || { visitors: 0, beacons: 0 };
            const conf = Math.min(item.visitors, pageConfMap.get(pKey) || 0);
            return {
              page: pKey,
              visitors: item.visitors,
              configured: conf,
              anonymous: Math.max(0, item.visitors - conf),
              beacons: item.beacons,
            };
          });

          const countries = rCountries
            .map((row) => ({
              country: String(row.country || "XX").toUpperCase().slice(0, 2) || "XX",
              visitors: n(row.visitors),
              networks: n(row.networks),
            }))
            .filter((c) => c.visitors > 0);

          const payload = {
            ok: true,
            configured: true,
            writeEnabled: Boolean(env.TALKMAP_ANALYTICS),
            storage: "analytics_engine",
            dataset,
            window: winKey,
            summary,
            ratio,
            pages,
            countries,
            generatedAt: Date.now(),
          };
          aeCache.set(winKey, { ts: Date.now(), payload });
          return outJson(payload);
        } catch (err) {
          const msg = String((err && (err.rawText || err.message)) || "");
          // Dataset has not received its first datapoint yet — return empty cleanly
          if (/unknown table|does not exist|not found/i.test(msg)) {
            return outJson(emptyPayload({
              configured: true,
              writeEnabled: Boolean(env.TALKMAP_ANALYTICS),
              empty: true,
            }));
          }
          return outJson({
            ok: false,
            configured: true,
            error: `Analytics Engine query failed (${err && err.status ? `HTTP ${err.status}` : "network error"}). Check CF_ACCOUNT_ID and CF_ANALYTICS_TOKEN.`,
          }, 502);
        }
      }

      if (url.pathname === "/admin/usage/perm" && request.method === "POST") {
        const auth = await resolveAdminAuth();
        if (!auth.ok) return outJson({ ok: false, error: auth.error }, auth.status);
        let body = {};
        try {
          const parsed = await request.json();
          if (parsed && typeof parsed === "object") body = parsed;
        } catch {
          return outJson({ ok: false, error: "Invalid JSON payload." }, 400);
        }
        const call = stripEqslBaseCall(body.callsign || "");
        if (!call) return outJson({ ok: false, error: "Enter a valid amateur radio callsign." }, 400);
        const norm = normalizeEqslPerm({
          multiEvent: body.multiEvent,
          noExpiry: body.noExpiry,
          maxEvents: body.maxEvents,
          updatedAt: Date.now(),
        });
        const key = `eqsl:perm:${call}`;
        if (!norm.multiEvent && !norm.noExpiry) {
          await kv.delete(key);
          return outJson({ ok: true, callsign: call, removed: true, perm: normalizeEqslPerm(null) });
        }
        await kv.put(key, JSON.stringify(norm));
        return outJson({ ok: true, callsign: call, removed: false, perm: norm });
      }

      const delMatch = url.pathname.match(/^\/admin\/usage\/([A-Za-z0-9%/-]{2,24})$/);
      if (delMatch && request.method === "DELETE") {
        const auth = await resolveAdminAuth();
        if (!auth.ok) return outJson({ ok: false, error: auth.error }, auth.status);
        let call = "";
        try {
          call = decodeURIComponent(delMatch[1]).trim().toUpperCase();
        } catch {
          return outJson({ ok: false, error: "Invalid callsign." }, 400);
        }
        if (!USAGE_DEL_RE.test(call)) {
          return outJson({ ok: false, error: "Invalid callsign." }, 400);
        }
        const key = `usage:call:${call}`;
        const existing = await kv.get(key);
        if (existing !== null) await kv.delete(key);
        return outJson({ ok: true, callsign: call, deleted: existing !== null });
      }

      return outJson({ ok: false, error: "Not found" }, 404);
    }

    // --- Temporary 7-Day eQSL Card Issuer (Cloudflare KV TTL, zero API keys stored) ---
    if (url.pathname.startsWith("/eqsl/")) {
      const jsonHdr = {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      };
      const kv = env.TALKMAP_EQSL;
      if (!kv) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: "eQSL temporary storage is not configured yet (bind a Cloudflare KV namespace as TALKMAP_EQSL in wrangler.jsonc).",
          }),
          { status: 503, headers: jsonHdr }
        );
      }

      const eqslJson = (obj, status = 200) =>
        new Response(JSON.stringify(obj), { status, headers: jsonHdr });

      try {
        // GET /eqsl/event/:call[?id=<eventId>] (public event metadata + active event list)
        const metaMatch = url.pathname.match(/^\/eqsl\/event\/([A-Za-z0-9]{2,15})\/?$/);
        if (metaMatch && request.method === "GET") {
          const now = Date.now();
          const owner = stripEqslBaseCall(metaMatch[1]);
          const reqId = sanitizeEqslEventId(url.searchParams.get("id") || "");
          const perm = owner ? await getOwnerPermWorker(kv, owner) : normalizeEqslPerm(null);
          const activeList = owner ? await listOwnerActiveEventsWorker(kv, owner, now) : [];
          const meta = reqId
            ? activeList.find((m) => (m.eventId || "default") === reqId) || null
            : (activeList[0] || null);
          if (!meta) {
            return eqslJson(
              {
                ok: false,
                active: false,
                perm,
                events: summarizeEqslEvents(activeList),
                error: `No active eQSL event for ${owner} right now.`,
              },
              404
            );
          }
          return eqslJson({
            ok: true,
            active: true,
            event: meta,
            events: summarizeEqslEvents(activeList),
            multiEvent: activeList.length > 1 || perm.multiEvent,
            perm,
          });
        }

        // GET /eqsl/image/:call[?id=<eventId>] (verified raster image bytes, nosniff)
        const imgMatch = url.pathname.match(/^\/eqsl\/image\/([A-Za-z0-9]{2,15})\/?$/);
        if (imgMatch && request.method === "GET") {
          const owner = stripEqslBaseCall(imgMatch[1]);
          const meta = owner ? await resolveOwnerEventWorker(kv, owner, url.searchParams.get("id") || "", Date.now()) : null;
          if (!meta) {
            return new Response("Event not found or expired", { status: 404, headers: corsHeaders });
          }
          const buf = await kv.get(eqslKvKey("img", owner, meta.eventId), "arrayBuffer");
          if (!buf || !buf.byteLength) {
            return new Response("Image not found", { status: 404, headers: corsHeaders });
          }
          const mime = verifyImageMagicBytes(new Uint8Array(buf));
          if (!mime) {
            return new Response("Invalid stored image", { status: 415, headers: corsHeaders });
          }
          return new Response(buf, {
            status: 200,
            headers: {
              ...corsHeaders,
              "Content-Type": mime,
              "X-Content-Type-Options": "nosniff",
              "Cache-Control": "public, max-age=300",
            },
          });
        }

        // GET /eqsl/ncs-photo/:call[?id=<eventId>] (public verified NCS portrait badge image)
        const ncsImgMatch = url.pathname.match(/^\/eqsl\/ncs-photo\/([A-Za-z0-9]{2,15})\/?$/);
        if (ncsImgMatch && request.method === "GET") {
          const owner = stripEqslBaseCall(ncsImgMatch[1]);
          const meta = owner ? await resolveOwnerEventWorker(kv, owner, url.searchParams.get("id") || "", Date.now()) : null;
          if (!meta) {
            return new Response("Event not found or expired", { status: 404, headers: corsHeaders });
          }
          const buf = await kv.get(eqslKvKey("ncsimg", owner, meta.eventId), "arrayBuffer");
          if (!buf || !buf.byteLength) {
            return new Response("NCS photo not found", { status: 404, headers: corsHeaders });
          }
          const mime = verifyImageMagicBytes(new Uint8Array(buf));
          if (!mime) {
            return new Response("Invalid stored image", { status: 415, headers: corsHeaders });
          }
          return new Response(buf, {
            status: 200,
            headers: {
              ...corsHeaders,
              "Content-Type": mime,
              "X-Content-Type-Options": "nosniff",
              "Cache-Control": "public, max-age=300",
            },
          });
        }

        // GET /eqsl/caller-qrz-photo?owner=<owner>&call=<caller>[&id=<eventId>]
        if (url.pathname === "/eqsl/caller-qrz-photo" && request.method === "GET") {
          const owner = stripEqslBaseCall(url.searchParams.get("owner") || "");
          const caller = stripEqslBaseCall(url.searchParams.get("call") || "");
          if (!owner || !caller) {
            return eqslJson({ ok: false, error: "Valid owner and caller callsigns are required." }, 400);
          }
          const meta = await resolveOwnerEventWorker(kv, owner, url.searchParams.get("id") || "", Date.now());
          if (!meta) {
            return eqslJson({ ok: false, error: "Event not found or expired." }, 404);
          }
          if (!meta.allowCallerPhoto) {
            return eqslJson({ ok: false, error: "Caller QRZ photos are not enabled for this event." }, 403);
          }
          const qsosByCall = (await kv.get(eqslKvKey("qsos", owner, meta.eventId), "json")) || {};
          const matches = Array.isArray(qsosByCall[caller]) ? qsosByCall[caller] : [];
          if (!matches.length) {
            return eqslJson({ ok: false, error: "Callsign not found in this event log." }, 404);
          }
          if (!env || !env.QRZ_USER || !env.QRZ_PASS) {
            return eqslJson({ ok: false, error: "QRZ photo lookup is not configured on this server." }, 503);
          }
          const ip = request.headers.get("CF-Connecting-IP") || "anon";
          const rlKey = `eqsl:rl:cimg:${ip}`;
          const now = Date.now();
          const rl = (await kv.get(rlKey, "json")) || { count: 0, windowStart: now };
          const activeCount = (now - (rl.windowStart || 0)) < 60000 ? (rl.count || 0) : 0;
          if (activeCount >= 20) {
            return eqslJson({ ok: false, error: "Too many requests. Please wait a moment and try again." }, 429);
          }
          await kv.put(rlKey, JSON.stringify({ count: activeCount + 1, windowStart: activeCount > 0 ? rl.windowStart : now }), { expirationTtl: 60 });
          const profile = await fetchQrzProfile(env, caller);
          if (profile.status !== 200 || !profile.payload || !profile.payload.image) {
            return eqslJson({ ok: false, error: `No profile photo found on QRZ.com for ${caller}.` }, 404);
          }
          const imgUrl = String(profile.payload.image).replace(/^http:\/\//i, "https://");
          const fetched = await safeFetchRasterImageWorker(imgUrl);
          if (!fetched.ok) {
            return eqslJson({ ok: false, error: fetched.error || "Could not download QRZ photo." }, fetched.status || 502);
          }
          return new Response(fetched.bytes, {
            status: 200,
            headers: {
              ...corsHeaders,
              "Content-Type": fetched.mime,
              "X-Content-Type-Options": "nosniff",
              "Cache-Control": "public, max-age=300",
            },
          });
        }

        // GET /eqsl/lookup?owner=<owner>&call=<caller>[&id=<eventId>] (returns ALL matching event cards when id is omitted)
        if (url.pathname === "/eqsl/lookup" && request.method === "GET") {
          const now = Date.now();
          const owner = stripEqslBaseCall(url.searchParams.get("owner") || "");
          const caller = stripEqslBaseCall(url.searchParams.get("call") || "");
          const reqId = sanitizeEqslEventId(url.searchParams.get("id") || "");
          if (!owner || !caller) {
            return eqslJson({ ok: false, error: "Valid owner and caller callsigns are required." }, 400);
          }
          const activeMetas = await listOwnerActiveEventsWorker(kv, owner, now);
          const targets = reqId
            ? activeMetas.filter((m) => (m.eventId || "default") === reqId)
            : activeMetas;
          if (!targets.length) {
            return eqslJson(
              { ok: false, active: false, error: `No active eQSL event for ${owner} right now.` },
              404
            );
          }
          const results = [];
          await Promise.all(
            targets.map(async (meta) => {
              const evId = meta.eventId || "default";
              const qsosByCall = (await kv.get(eqslKvKey("qsos", owner, evId), "json")) || {};
              const matches = Array.isArray(qsosByCall[caller]) ? qsosByCall[caller] : [];
              if (!matches.length) return;
              let prize = null;
              if (meta.prizesDrawn) {
                const prizes = await kv.get(eqslKvKey("prizes", owner, evId), "json");
                if (prizes && prizes.byCall && prizes.byCall[caller]) {
                  prize = { serial: prizes.byCall[caller], total: prizes.total };
                }
              }
              results.push({ eventId: evId, event: meta, matches, prize });
            })
          );
          results.sort((a, b) => (Number(b.event.createdAt) || 0) - (Number(a.event.createdAt) || 0));
          const first = results[0] || null;
          return eqslJson({
            ok: true,
            active: true,
            call: caller,
            event: first ? first.event : targets[0],
            matches: first ? first.matches : [],
            prize: first ? first.prize : null,
            results,
            activeEventCount: activeMetas.length,
          });
        }

        // --- Callsign Verification & Passcode Auth Endpoints ---
        if (url.pathname === "/eqsl/auth/send-code" && request.method === "POST") {
          let body = {};
          try {
            const parsed = await request.json();
            if (parsed && typeof parsed === "object") body = parsed;
          } catch {
            return eqslJson({ ok: false, error: "Invalid JSON payload." }, 400);
          }
          const callsign = stripEqslBaseCall(body.callsign);
          if (!callsign) {
            return eqslJson({ ok: false, error: "Enter a valid amateur radio callsign." }, 400);
          }
          if (!env || !env.QRZ_USER || !env.QRZ_PASS) {
            return eqslJson({
              ok: false,
              error: "QRZ XML lookup credentials are not configured on this server (set QRZ_USER and QRZ_PASS).",
            }, 503);
          }
          if (!String(env.RESEND_API_KEY || "").trim() || !String(env.EMAIL_FROM || "").trim()) {
            return eqslJson({
              ok: false,
              error: "Email delivery is not configured on this server (set RESEND_API_KEY and EMAIL_FROM).",
            }, 503);
          }
          const now = Date.now();
          const rlKey = `eqsl:rl:otp:${callsign}`;
          const rl = (await kv.get(rlKey, "json")) || { count: 0, lastSentAt: 0, windowStart: now };
          if (rl.lastSentAt && now - rl.lastSentAt < EQSL_OTP_COOLDOWN_SEC * 1000) {
            const waitSec = Math.max(1, Math.ceil((EQSL_OTP_COOLDOWN_SEC * 1000 - (now - rl.lastSentAt)) / 1000));
            return eqslJson({
              ok: false,
              retryAfterSec: waitSec,
              error: `Please wait ${waitSec}s before requesting another code.`,
            }, 429);
          }
          const activeCount = now - (rl.windowStart || 0) < 86400000 ? (rl.count || 0) : 0;
          if (activeCount >= EQSL_OTP_DAILY_CAP) {
            return eqslJson({
              ok: false,
              error: "Daily verification code limit reached (5 codes per 24 hours). Please try again later.",
            }, 429);
          }
          const qrzEmail = await lookupQrzEmailForCall(env, callsign);
          if (!qrzEmail.ok) {
            return eqslJson({ ok: false, error: qrzEmail.error }, qrzEmail.status || 404);
          }
          const code = eqslGenerateSixDigitOtp();
          const maskedEmail = eqslMaskEmail(qrzEmail.email);
          const sendRes = await sendEqslVerificationEmail(env, { toEmail: qrzEmail.email, callsign, code });
          if (!sendRes.ok) {
            return eqslJson({ ok: false, error: sendRes.error }, sendRes.status || 502);
          }
          const salt = eqslRandomHex(16);
          const hash = await eqslDerivePbkdf2Hash(code, salt, EQSL_PBKDF2_ITERATIONS);
          await kv.put(
            `eqsl:otp:${callsign}`,
            JSON.stringify({ hash, salt, iterations: EQSL_PBKDF2_ITERATIONS, attempts: 0, sentAt: now, maskedEmail }),
            { expirationTtl: EQSL_OTP_TTL_SEC }
          );
          const windowStart = activeCount > 0 ? rl.windowStart : now;
          await kv.put(
            rlKey,
            JSON.stringify({ count: activeCount + 1, lastSentAt: now, windowStart }),
            { expirationTtl: 86400 }
          );
          return eqslJson({
            ok: true,
            callsign,
            maskedEmail,
            cooldownSec: EQSL_OTP_COOLDOWN_SEC,
            expiresInSec: EQSL_OTP_TTL_SEC,
          });
        }

        if (url.pathname === "/eqsl/auth/verify-setup" && request.method === "POST") {
          let body = {};
          try {
            const parsed = await request.json();
            if (parsed && typeof parsed === "object") body = parsed;
          } catch {
            return eqslJson({ ok: false, error: "Invalid JSON payload." }, 400);
          }
          const callsign = stripEqslBaseCall(body.callsign);
          const code = String(body.code || "").replace(/\s+/g, "");
          const passcode = String(body.passcode || "");
          if (!callsign) {
            return eqslJson({ ok: false, error: "Enter a valid amateur radio callsign." }, 400);
          }
          if (!/^\d{6}$/.test(code)) {
            return eqslJson({ ok: false, error: "Enter the 6-digit verification code from your email." }, 400);
          }
          if (passcode.length < EQSL_PASSCODE_MIN_LEN || passcode.length > EQSL_PASSCODE_MAX_LEN) {
            return eqslJson({
              ok: false,
              error: `Choose a passcode between ${EQSL_PASSCODE_MIN_LEN} and ${EQSL_PASSCODE_MAX_LEN} characters.`,
            }, 400);
          }
          const otpKey = `eqsl:otp:${callsign}`;
          const otpRec = await kv.get(otpKey, "json");
          if (!otpRec || !otpRec.hash || !otpRec.salt) {
            return eqslJson({ ok: false, error: "Verification code expired or not found. Request a new code." }, 400);
          }
          if ((otpRec.attempts || 0) >= EQSL_OTP_MAX_ATTEMPTS) {
            await kv.delete(otpKey);
            return eqslJson({ ok: false, error: "Too many invalid attempts. Request a new verification code." }, 429);
          }
          const candidateHash = await eqslDerivePbkdf2Hash(code, otpRec.salt, otpRec.iterations || EQSL_PBKDF2_ITERATIONS);
          if (!eqslConstantTimeEqualHex(candidateHash, otpRec.hash)) {
            const nextAttempts = (otpRec.attempts || 0) + 1;
            if (nextAttempts >= EQSL_OTP_MAX_ATTEMPTS) {
              await kv.delete(otpKey);
              return eqslJson({ ok: false, error: "Too many invalid attempts. Request a new verification code." }, 429);
            }
            const remSec = Math.max(60, Math.floor(((otpRec.sentAt || Date.now()) + EQSL_OTP_TTL_SEC * 1000 - Date.now()) / 1000));
            await kv.put(otpKey, JSON.stringify({ ...otpRec, attempts: nextAttempts }), { expirationTtl: remSec });
            const left = EQSL_OTP_MAX_ATTEMPTS - nextAttempts;
            return eqslJson({
              ok: false,
              error: `Invalid verification code (${left} attempt${left === 1 ? "" : "s"} remaining).`,
            }, 401);
          }
          const authKey = `eqsl:auth:${callsign}`;
          const existingAuth = await kv.get(authKey, "json");
          const passVersion = ((existingAuth && Number(existingAuth.passVersion)) || 0) + 1;
          const passSalt = eqslRandomHex(16);
          const passHash = await eqslDerivePbkdf2Hash(passcode, passSalt, EQSL_PBKDF2_ITERATIONS);
          const now = Date.now();
          await kv.put(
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
            kv.delete(otpKey),
            kv.delete(`eqsl:rl:login:${callsign}`),
          ]);
          const session = await createEqslSession(kv, callsign, passVersion);
          return eqslJson({
            ok: true,
            callsign,
            token: session.token,
            expiresAt: session.expiresAt,
            isReset: Boolean(existingAuth),
          });
        }

        if (url.pathname === "/eqsl/auth/login" && request.method === "POST") {
          let body = {};
          try {
            const parsed = await request.json();
            if (parsed && typeof parsed === "object") body = parsed;
          } catch {
            return eqslJson({ ok: false, error: "Invalid JSON payload." }, 400);
          }
          const callsign = stripEqslBaseCall(body.callsign);
          const passcode = String(body.passcode || "");
          if (!callsign || !passcode || passcode.length > EQSL_PASSCODE_MAX_LEN) {
            return eqslJson({ ok: false, error: "Enter your callsign and passcode." }, 400);
          }
          const now = Date.now();
          const rlKey = `eqsl:rl:login:${callsign}`;
          const rl = (await kv.get(rlKey, "json")) || { failed: 0, lockedUntil: 0 };
          if (rl.lockedUntil && now < rl.lockedUntil) {
            const mins = Math.max(1, Math.ceil((rl.lockedUntil - now) / 60000));
            return eqslJson({
              ok: false,
              error: `Too many failed attempts. Try again in ${mins} min or reset your passcode via email code.`,
            }, 429);
          }
          const authRec = await kv.get(`eqsl:auth:${callsign}`, "json");
          if (!authRec || !authRec.hash || !authRec.salt) {
            return eqslJson({
              ok: false,
              error: `${callsign} has not been verified yet. Switch to "Verify Callsign" to receive a code at your QRZ email.`,
            }, 404);
          }
          const candidateHash = await eqslDerivePbkdf2Hash(passcode, authRec.salt, authRec.iterations || EQSL_PBKDF2_ITERATIONS);
          if (!eqslConstantTimeEqualHex(candidateHash, authRec.hash)) {
            const nextFailed = (now < (rl.lockedUntil || 0) ? 0 : (rl.failed || 0)) + 1;
            if (nextFailed >= EQSL_LOGIN_MAX_ATTEMPTS) {
              await kv.put(
                rlKey,
                JSON.stringify({ failed: nextFailed, lockedUntil: now + EQSL_LOGIN_LOCKOUT_MS }),
                { expirationTtl: Math.ceil(EQSL_LOGIN_LOCKOUT_MS / 1000) }
              );
              return eqslJson({
                ok: false,
                error: "Too many failed attempts. Account locked for 15 minutes — or reset your passcode via email code.",
              }, 429);
            }
            await kv.put(
              rlKey,
              JSON.stringify({ failed: nextFailed, lockedUntil: 0 }),
              { expirationTtl: Math.ceil(EQSL_LOGIN_LOCKOUT_MS / 1000) }
            );
            const left = EQSL_LOGIN_MAX_ATTEMPTS - nextFailed;
            return eqslJson({
              ok: false,
              error: `Incorrect passcode (${left} attempt${left === 1 ? "" : "s"} remaining before temporary lockout).`,
            }, 401);
          }
          await kv.delete(rlKey);
          const session = await createEqslSession(kv, callsign, authRec.passVersion || 1);
          return eqslJson({
            ok: true,
            callsign,
            token: session.token,
            expiresAt: session.expiresAt,
          });
        }

        if (url.pathname === "/eqsl/auth/logout" && request.method === "POST") {
          const token = readEqslBearerToken(request);
          if (token) await kv.delete(`eqsl:sess:${token}`);
          return eqslJson({ ok: true });
        }

        // Authenticated owner routes: GET /eqsl/logs/:call, POST /eqsl/publish, POST /eqsl/draw, GET /eqsl/winners/:call, DELETE /eqsl/event/:call
        const ownerCheck = await resolveEqslOwnerAuth(request, kv);
        if (!ownerCheck.ok) {
          return eqslJson({ ok: false, error: ownerCheck.error }, ownerCheck.status || 401);
        }
        const verifiedOwner = ownerCheck.ownerCallsign;

        // GET /eqsl/logs/:call[?eventId=...] (owner only — download all uploaded QSOs)
        const logsMatch = url.pathname.match(/^\/eqsl\/logs\/([A-Za-z0-9]{2,15})\/?$/);
        if (logsMatch && request.method === "GET") {
          const reqOwner = stripEqslBaseCall(logsMatch[1]);
          if (reqOwner !== verifiedOwner) {
            return eqslJson({ ok: false, error: "Your credentials do not match this event owner." }, 403);
          }
          const reqId = sanitizeEqslEventId(url.searchParams.get("eventId") || url.searchParams.get("id") || "");
          const meta = await resolveOwnerEventWorker(kv, verifiedOwner, reqId, Date.now());
          if (!meta) {
            return eqslJson({ ok: false, error: "No active event found." }, 404);
          }
          const qsosByCall = (await kv.get(eqslKvKey("qsos", verifiedOwner, meta.eventId), "json")) || {};
          return eqslJson({ ok: true, event: meta, qsos: flattenEqslQsosByCall(qsosByCall) });
        }

        // GET /eqsl/winners/:call[?eventId=...] (owner only)
        const winMatch = url.pathname.match(/^\/eqsl\/winners\/([A-Za-z0-9]{2,15})\/?$/);
        if (winMatch && request.method === "GET") {
          const reqOwner = stripEqslBaseCall(winMatch[1]);
          if (reqOwner !== verifiedOwner) {
            return eqslJson({ ok: false, error: "Your credentials do not match this event owner." }, 403);
          }
          const reqId = sanitizeEqslEventId(url.searchParams.get("eventId") || url.searchParams.get("id") || "");
          const meta = await resolveOwnerEventWorker(kv, verifiedOwner, reqId, Date.now());
          if (!meta) {
            return eqslJson({ ok: false, error: "No active event found." }, 404);
          }
          const prizes = (await kv.get(eqslKvKey("prizes", verifiedOwner, meta.eventId), "json")) || null;
          return eqslJson({
            ok: true,
            eventId: meta.eventId || "default",
            eventCode: meta.eventCode,
            eventName: meta.eventName,
            prizes,
          });
        }

        // DELETE /eqsl/event/:call[?eventId=...] (owner only, clears specified event immediately)
        if (metaMatch && request.method === "DELETE") {
          const reqOwner = stripEqslBaseCall(metaMatch[1]);
          if (reqOwner !== verifiedOwner) {
            return eqslJson({ ok: false, error: "Your credentials do not match this event owner." }, 403);
          }
          const now = Date.now();
          const reqId = sanitizeEqslEventId(url.searchParams.get("eventId") || url.searchParams.get("id") || "");
          const activeList = await listOwnerActiveEventsWorker(kv, verifiedOwner, now);
          const target = reqId
            ? activeList.find((m) => (m.eventId || "default") === reqId)
            : activeList[0];
          const evId = target ? (target.eventId || "default") : (reqId || "default");
          await Promise.all([
            kv.delete(eqslKvKey("meta", verifiedOwner, evId)),
            kv.delete(eqslKvKey("qsos", verifiedOwner, evId)),
            kv.delete(eqslKvKey("img", verifiedOwner, evId)),
            kv.delete(eqslKvKey("ncsimg", verifiedOwner, evId)),
            kv.delete(eqslKvKey("prizes", verifiedOwner, evId)),
          ]);
          const remaining = activeList.filter((m) => (m.eventId || "default") !== evId);
          await saveOwnerIndexWorker(kv, verifiedOwner, remaining);
          return eqslJson({
            ok: true,
            cleared: true,
            clearedEventId: evId,
            ownerCallsign: verifiedOwner,
            events: summarizeEqslEvents(remaining),
          });
        }

        // POST /eqsl/fetch-image (owner only — safe HTTPS image URL fetch for 16:10 cropper)
        if (url.pathname === "/eqsl/fetch-image" && request.method === "POST") {
          let body = {};
          try {
            const parsed = await request.json();
            if (parsed && typeof parsed === "object") body = parsed;
          } catch {
            return eqslJson({ ok: false, error: "Invalid JSON payload." }, 400);
          }
          const rlKey = `eqsl:rl:img:${verifiedOwner}`;
          const now = Date.now();
          const rl = (await kv.get(rlKey, "json")) || { count: 0, windowStart: now };
          const activeCount = now - (rl.windowStart || 0) < 60000 ? (rl.count || 0) : 0;
          if (activeCount >= 10) {
            return eqslJson({ ok: false, error: "Too many image fetches. Please wait a minute and try again." }, 429);
          }
          await kv.put(rlKey, JSON.stringify({ count: activeCount + 1, windowStart: activeCount > 0 ? rl.windowStart : now }), { expirationTtl: 60 });
          const fetched = await safeFetchRasterImageWorker(body.url);
          if (!fetched.ok) return eqslJson({ ok: false, error: fetched.error }, fetched.status || 400);
          return eqslJson({ ok: true, mime: fetched.mime, dataUrl: fetched.dataUrl });
        }

        // GET /eqsl/host-qrz-photo (owner only — safely fetches host's own QRZ portrait as data URL)
        if (url.pathname === "/eqsl/host-qrz-photo" && request.method === "GET") {
          if (!env || !env.QRZ_USER || !env.QRZ_PASS) {
            return eqslJson({ ok: false, error: "QRZ XML lookup credentials are not configured on this server." }, 503);
          }
          const profile = await fetchQrzProfile(env, verifiedOwner);
          if (profile.status !== 200 || !profile.payload || !profile.payload.image) {
            return eqslJson({ ok: false, error: `No profile photo found on QRZ.com for ${verifiedOwner}.` }, 404);
          }
          const imgUrl = String(profile.payload.image).replace(/^http:\/\//i, "https://");
          const fetched = await safeFetchRasterImageWorker(imgUrl);
          if (!fetched.ok) return eqslJson({ ok: false, error: fetched.error || "Could not download QRZ photo." }, fetched.status || 502);
          return eqslJson({
            ok: true,
            mime: fetched.mime,
            dataUrl: fetched.dataUrl,
            grid: profile.payload.grid || "",
          });
        }

        // POST /eqsl/update-design (owner only — change design, theme, grid, photo, NCS badge & caller options live)
        if (url.pathname === "/eqsl/update-design" && request.method === "POST") {
          let body = {};
          try {
            const parsed = await request.json();
            if (parsed && typeof parsed === "object") body = parsed;
          } catch {
            return eqslJson({ ok: false, error: "Invalid JSON payload." }, 400);
          }
          const now = Date.now();
          const reqId = sanitizeEqslEventId(body.eventId || "");
          const existing = await resolveOwnerEventWorker(kv, verifiedOwner, reqId, now);
          if (!existing) {
            return eqslJson({ ok: false, error: "No active event found to update." }, 404);
          }
          const evId = existing.eventId || "default";
          const cardStyle = EQSL_CARD_STYLES.has(String(body.cardStyle || "").toLowerCase())
            ? String(body.cardStyle).toLowerCase()
            : (existing.cardStyle || "photo");
          const cardTheme = EQSL_CARD_THEMES.has(String(body.cardTheme || "").toLowerCase())
            ? String(body.cardTheme).toLowerCase()
            : (existing.cardTheme || "midnight");
          const cardFontScale = body.cardFontScale !== undefined
            ? sanitizeEqslFontScale(body.cardFontScale)
            : sanitizeEqslFontScale(existing.cardFontScale);
          const cardFontColor = body.cardFontColor !== undefined
            ? sanitizeEqslHexColor(body.cardFontColor)
            : sanitizeEqslHexColor(existing.cardFontColor);
          const cardAccentColor = body.cardAccentColor !== undefined
            ? sanitizeEqslHexColor(body.cardAccentColor)
            : sanitizeEqslHexColor(existing.cardAccentColor);
          const hostGrid = body.hostGrid !== undefined
            ? normalizeEqslGrid(body.hostGrid)
            : normalizeEqslGrid(existing.hostGrid);
          const allowCallerDesign = body.allowCallerDesign !== undefined
            ? Boolean(body.allowCallerDesign)
            : Boolean(existing.allowCallerDesign);
          const rawCallerShape = String(body.callerPhotoShape || "").toLowerCase();
          const allowCallerPhoto = body.callerPhotoShape !== undefined
            ? (rawCallerShape === "rounded" || rawCallerShape === "circle")
            : (body.allowCallerPhoto !== undefined
              ? Boolean(body.allowCallerPhoto)
              : Boolean(existing.allowCallerPhoto));
          const existingCallerShape = (existing.callerPhotoShape === "rounded" || existing.callerPhotoShape === "circle")
            ? existing.callerPhotoShape
            : "circle";
          const callerPhotoShape = !allowCallerPhoto
            ? "none"
            : ((rawCallerShape === "rounded" || rawCallerShape === "circle") ? rawCallerShape : existingCallerShape);
          if ((cardStyle === "globe" || cardStyle === "world" || allowCallerDesign) && !hostGrid) {
            return eqslJson({ ok: false, error: "Enter a valid 4- or 6-character Maidenhead grid locator (e.g. LL75NB) for Globe/World Map or caller design selection." }, 400);
          }

          const putOpts = eqslKvPutOpts(existing.expiresAt, now);
          const puts = [];
          let hasImage = Boolean(existing.hasImage || existing.cardStyle === "photo");
          let imageMime = existing.imageMime || "";
          if (body.imageDataUrl) {
            const parsedImg = decodeEqslDataUrl(body.imageDataUrl);
            if (!parsedImg.ok) {
              return eqslJson({ ok: false, error: parsedImg.error }, parsedImg.status || 400);
            }
            puts.push(kv.put(eqslKvKey("img", verifiedOwner, evId), parsedImg.bytes.buffer, putOpts));
            hasImage = true;
            imageMime = parsedImg.mime;
          } else if (hasImage) {
            const existingImg = await kv.get(eqslKvKey("img", verifiedOwner, evId), "arrayBuffer");
            hasImage = Boolean(existingImg && existingImg.byteLength);
          }
          if (cardStyle === "photo" && !hasImage) {
            return eqslJson({ ok: false, error: "Upload or load a background photo before switching to Photo card design." }, 400);
          }

          const reqShape = EQSL_NCS_PHOTO_SHAPES.has(String(body.ncsPhotoShape || "").toLowerCase())
            ? String(body.ncsPhotoShape).toLowerCase()
            : (existing.ncsPhotoShape || "none");
          let hasNcsBytes = Boolean(existing.hasNcsPhoto);
          let ncsPhotoMime = existing.ncsPhotoMime || "";
          if (reqShape !== "none" && body.ncsPhotoDataUrl) {
            const parsedNcs = decodeEqslDataUrl(body.ncsPhotoDataUrl);
            if (!parsedNcs.ok) {
              return eqslJson({ ok: false, error: parsedNcs.error }, parsedNcs.status || 400);
            }
            puts.push(kv.put(eqslKvKey("ncsimg", verifiedOwner, evId), parsedNcs.bytes.buffer, putOpts));
            hasNcsBytes = true;
            ncsPhotoMime = parsedNcs.mime;
          } else if (reqShape !== "none" && hasNcsBytes) {
            const existingNcs = await kv.get(eqslKvKey("ncsimg", verifiedOwner, evId), "arrayBuffer");
            hasNcsBytes = Boolean(existingNcs && existingNcs.byteLength);
          }
          const finalNcsShape = (reqShape !== "none" && hasNcsBytes) ? reqShape : "none";

          const meta = {
            ...existing,
            eventId: evId,
            cardStyle,
            cardTheme,
            cardFontScale,
            cardFontColor,
            cardAccentColor,
            hostGrid,
            hasImage,
            imageMime,
            allowCallerDesign,
            allowCallerPhoto,
            callerPhotoShape,
            ncsPhotoShape: finalNcsShape,
            hasNcsPhoto: Boolean(finalNcsShape !== "none" && hasNcsBytes),
            ncsPhotoMime: hasNcsBytes ? ncsPhotoMime : "",
          };
          puts.push(kv.put(eqslKvKey("meta", verifiedOwner, evId), JSON.stringify(meta), putOpts));
          await Promise.all(puts);
          return eqslJson({ ok: true, event: meta });
        }

        // POST /eqsl/publish (create event with 0 QSOs allowed OR merge new QSOs into active event)
        if (url.pathname === "/eqsl/publish" && request.method === "POST") {
          let body = {};
          try {
            const parsed = await request.json();
            if (parsed && typeof parsed === "object") body = parsed;
          } catch {
            return eqslJson({ ok: false, error: "Invalid JSON payload." }, 400);
          }

          const now = Date.now();
          const perm = await getOwnerPermWorker(kv, verifiedOwner);
          const activeList = await listOwnerActiveEventsWorker(kv, verifiedOwner, now);
          const createNew = Boolean(body.createNew);
          const reqId = sanitizeEqslEventId(body.eventId || "");
          const existing = createNew
            ? null
            : (reqId
              ? (activeList.find((m) => (m.eventId || "default") === reqId) || null)
              : (activeList[0] || null));

          if (!existing) {
            if (activeList.length > 0) {
              if (!perm.multiEvent) {
                return eqslJson(
                  {
                    ok: false,
                    error: `You already have an active event ("${activeList[0].eventName}"). Clear it manually or wait for its expiry before starting a new event.`,
                  },
                  409
                );
              }
              if (activeList.length >= perm.maxEvents) {
                return eqslJson(
                  {
                    ok: false,
                    error: `You have reached your maximum of ${perm.maxEvents} concurrent active events. Close one to create another.`,
                  },
                  409
                );
              }
            }
            const eventName = String(body.eventName || "").replace(/[\r\n<>]+/g, " ").trim().slice(0, 80);
            const commentPrefix = String(body.commentPrefix || eventName).replace(/[\r\n<>]+/g, " ").trim().slice(0, 80);
            const description = String(body.description || "").replace(/[\r\n<>]+/g, " ").trim().slice(0, 240);
            const pNorm = normEqslPrefix(commentPrefix);
            if (!eventName || !pNorm) {
              return eqslJson({ ok: false, error: "Event name is required." }, 400);
            }
            const allowNoExpiry = Boolean(perm.noExpiry && body.noExpiry);
            const dateCheck = validateEqslDates(body.startDate, body.stopDate, now, allowNoExpiry);
            if (!dateCheck.ok) {
              return eqslJson({ ok: false, error: dateCheck.error }, 400);
            }
            const cardStyle = EQSL_CARD_STYLES.has(String(body.cardStyle || "").toLowerCase())
              ? String(body.cardStyle).toLowerCase()
              : "photo";
            const cardTheme = EQSL_CARD_THEMES.has(String(body.cardTheme || "").toLowerCase())
              ? String(body.cardTheme).toLowerCase()
              : "midnight";
            const cardFontScale = sanitizeEqslFontScale(body.cardFontScale);
            const cardFontColor = sanitizeEqslHexColor(body.cardFontColor);
            const cardAccentColor = sanitizeEqslHexColor(body.cardAccentColor);
            const hostGrid = normalizeEqslGrid(body.hostGrid);
            const allowCallerDesign = Boolean(body.allowCallerDesign);
            const rawCallerShape = String(body.callerPhotoShape || "").toLowerCase();
            const allowCallerPhoto = body.callerPhotoShape !== undefined
              ? (rawCallerShape === "rounded" || rawCallerShape === "circle")
              : (body.allowCallerPhoto !== undefined ? Boolean(body.allowCallerPhoto) : true);
            const callerPhotoShape = !allowCallerPhoto
              ? "none"
              : ((rawCallerShape === "rounded" || rawCallerShape === "circle") ? rawCallerShape : "circle");
            if ((cardStyle === "globe" || cardStyle === "world" || allowCallerDesign) && !hostGrid) {
              return eqslJson({ ok: false, error: "Enter a valid 4- or 6-character Maidenhead grid locator (e.g. LL75NB) for Globe/World Map or caller design selection." }, 400);
            }
            const ncsPhotoShape = EQSL_NCS_PHOTO_SHAPES.has(String(body.ncsPhotoShape || "").toLowerCase())
              ? String(body.ncsPhotoShape).toLowerCase()
              : "none";

            let parsedImg = { ok: true, mime: "", bytes: null };
            if (cardStyle === "photo") {
              parsedImg = decodeEqslDataUrl(body.imageDataUrl);
              if (!parsedImg.ok) {
                return eqslJson({ ok: false, error: parsedImg.error }, parsedImg.status || 400);
              }
            }
            let parsedNcsImg = { ok: true, mime: "", bytes: null };
            if (ncsPhotoShape !== "none" && body.ncsPhotoDataUrl) {
              parsedNcsImg = decodeEqslDataUrl(body.ncsPhotoDataUrl);
              if (!parsedNcsImg.ok) {
                return eqslJson({ ok: false, error: parsedNcsImg.error }, parsedNcsImg.status || 400);
              }
            }

            const hasDefault = activeList.some((m) => (m.eventId || "default") === "default");
            const eventId = !hasDefault ? "default" : `ev-${now.toString(36)}-${eqslRandomHex(2)}`;
            const sanitized = sanitizeEqslQsos(body.qsos || [], pNorm);
            const putOpts = eqslKvPutOpts(dateCheck.expiresAt, now);
            const utcDateStr = new Date(now).toISOString().slice(0, 10).replace(/-/g, "");
            const codeSuffix = eventId === "default" ? "" : `-${eventId.slice(-4).toUpperCase()}`;
            const meta = {
              eventId,
              ownerCallsign: verifiedOwner,
              eventCode: `${verifiedOwner}-${utcDateStr}${codeSuffix}`,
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
              hasImage: Boolean(parsedImg.bytes),
              allowCallerDesign,
              allowCallerPhoto,
              callerPhotoShape,
              ncsPhotoShape: parsedNcsImg.bytes ? ncsPhotoShape : "none",
              hasNcsPhoto: Boolean(parsedNcsImg.bytes),
              ncsPhotoMime: parsedNcsImg.mime,
              imageMime: parsedImg.mime,
              prizeTotal: 0,
              prizesDrawn: false,
              prizesDrawnAt: 0,
            };
            const puts = [
              kv.put(eqslKvKey("meta", verifiedOwner, eventId), JSON.stringify(meta), putOpts),
              kv.put(eqslKvKey("qsos", verifiedOwner, eventId), JSON.stringify(sanitized.byCall), putOpts),
            ];
            if (parsedImg.bytes) {
              puts.push(kv.put(eqslKvKey("img", verifiedOwner, eventId), parsedImg.bytes.buffer, putOpts));
            }
            if (parsedNcsImg.bytes) {
              puts.push(kv.put(eqslKvKey("ncsimg", verifiedOwner, eventId), parsedNcsImg.bytes.buffer, putOpts));
            }
            const nextActive = [meta, ...activeList];
            await Promise.all(puts);
            await saveOwnerIndexWorker(kv, verifiedOwner, nextActive);
            return eqslJson({
              ok: true,
              refreshed: false,
              addedCount: sanitized.qsoCount,
              duplicateCount: sanitized.duplicatesSkipped,
              event: meta,
              events: summarizeEqslEvents(nextActive),
              perm,
            });
          }

          const evId = existing.eventId || "default";
          if (existing.prizesDrawn) {
            return eqslJson(
              {
                ok: false,
                error: "Door Prize draw is already locked for this event. Clear the event manually to start a fresh one.",
              },
              409
            );
          }
          const activePrefixNorm = normEqslPrefix(existing.commentPrefix);
          const reqPrefixNorm = body.eventName ? normEqslPrefix(body.commentPrefix || body.eventName) : activePrefixNorm;
          if (reqPrefixNorm !== activePrefixNorm) {
            return eqslJson(
              {
                ok: false,
                error: `You already have an active event ("${existing.eventName}"). Clear it manually or wait for its expiry before starting a new event.`,
              },
              409
            );
          }

          const existingByCall = (await kv.get(eqslKvKey("qsos", verifiedOwner, evId), "json")) || {};
          const existingFlat = flattenEqslQsosByCall(existingByCall);
          const incomingList = Array.isArray(body.qsos) ? body.qsos : [];
          const mergedRaw = body.replaceAll ? incomingList : existingFlat.concat(incomingList);
          const sanitized = sanitizeEqslQsos(mergedRaw, activePrefixNorm);
          const addedCount = Math.max(0, sanitized.qsoCount - existingFlat.length);
          const putOpts = eqslKvPutOpts(existing.expiresAt, now);
          const meta = {
            ...existing,
            eventId: evId,
            qsoCount: sanitized.qsoCount,
            uniqueCallCount: sanitized.uniqueCallCount,
          };
          await Promise.all([
            kv.put(eqslKvKey("meta", verifiedOwner, evId), JSON.stringify(meta), putOpts),
            kv.put(eqslKvKey("qsos", verifiedOwner, evId), JSON.stringify(sanitized.byCall), putOpts),
          ]);
          const nextActive = activeList.map((m) => ((m.eventId || "default") === evId ? meta : m));
          return eqslJson({
            ok: true,
            refreshed: true,
            addedCount,
            duplicateCount: sanitized.duplicatesSkipped,
            event: meta,
            events: summarizeEqslEvents(nextActive),
            perm,
          });
        }

        // POST /eqsl/draw (one-time locked CSPRNG Door Prize draw: 001 to n)
        if (url.pathname === "/eqsl/draw" && request.method === "POST") {
          let body = {};
          try {
            const parsed = await request.json();
            if (parsed && typeof parsed === "object") body = parsed;
          } catch {
            body = {};
          }
          const now = Date.now();
          const reqId = sanitizeEqslEventId(body.eventId || "");
          const rawExisting = await resolveOwnerEventWorker(kv, verifiedOwner, reqId, now);
          if (!rawExisting) {
            return eqslJson({ ok: false, error: "Publish your event first before running the Door Prize draw." }, 404);
          }
          const evId = rawExisting.eventId || "default";
          if (rawExisting.prizesDrawn) {
            return eqslJson(
              { ok: false, error: "Door Prize draw has already been completed and locked for this event." },
              409
            );
          }
          const qsosByCall = (await kv.get(eqslKvKey("qsos", verifiedOwner, evId), "json")) || {};
          const countReq = Math.floor(Number(body.prizeCount) || 0);
          const drawRes = runEqslPrizeDraw(qsosByCall, countReq);
          if (!drawRes.ok) {
            return eqslJson({ ok: false, error: drawRes.error }, 400);
          }
          const putOpts = eqslKvPutOpts(rawExisting.expiresAt, now);
          const updatedMeta = {
            ...rawExisting,
            eventId: evId,
            prizeTotal: drawRes.prizes.total,
            prizesDrawn: true,
            prizesDrawnAt: drawRes.prizes.drawnAt,
          };
          await Promise.all([
            kv.put(eqslKvKey("prizes", verifiedOwner, evId), JSON.stringify(drawRes.prizes), putOpts),
            kv.put(eqslKvKey("meta", verifiedOwner, evId), JSON.stringify(updatedMeta), putOpts),
          ]);
          return eqslJson({ ok: true, event: updatedMeta, prizes: drawRes.prizes });
        }

        return eqslJson({ ok: false, error: "Not found" }, 404);
      } catch (err) {
        return eqslJson(
          { ok: false, error: err instanceof Error ? err.message : "eQSL relay error" },
          500
        );
      }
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
          const shiftIsoYmd = (ymd, deltaDays) => {
            const m = String(ymd || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
            if (!m) return "";
            const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + deltaDays * 86400000;
            return new Date(ms).toISOString().slice(0, 10);
          };
          const maxNum = Math.min(2000, Math.max(1, Number(body.max) || 250));
          const afterId = Math.max(0, Number(body.afterLogId) || 0);
          const wantNewest = body.newest === true && afterId === 0;
          const callFilter = String(body.call || "").trim().toUpperCase();
          const validCall = callFilter && CALLSIGN_RE.test(callFilter) ? callFilter : "";
          const startYmd = /^\d{4}-\d{2}-\d{2}$/.test(String(body.startDate || "").trim())
            ? String(body.startDate).trim()
            : "";
          const stopYmd = /^\d{4}-\d{2}-\d{2}$/.test(String(body.stopDate || "").trim())
            ? String(body.stopDate).trim()
            : startYmd;

          const fetchPage = async (pageMax, cursorId, extraOpt) => {
            const opts = [`MAX:${pageMax}`];
            if (cursorId > 0) opts.push(`AFTERLOGID:${cursorId}`);
            if (validCall) opts.push(`CALL:${validCall}`);
            if (extraOpt) opts.push(extraOpt);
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
              return {
                ok: false,
                httpStatus: st === "AUTH" ? 401 : 400,
                status: st || "FAIL",
                error: reasonText || fallback,
              };
            }
            const pageRecords = upstream.kv.ADIF ? parseAdifRecords(upstream.kv.ADIF) : [];
            let pageMaxId = 0;
            for (const r of pageRecords) {
              const n = Number(String(r.logid || "").replace(/\D/g, ""));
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
                const lid = String(r.logid || "").replace(/\D/g, "");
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
              const ka = String(a.qso_date || "").replace(/\D/g, "") + String(a.time_on || "").replace(/\D/g, "").padStart(4, "0").slice(0, 6);
              const kb = String(b.qso_date || "").replace(/\D/g, "") + String(b.time_on || "").replace(/\D/g, "").padStart(4, "0").slice(0, 6);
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
                if (r.errorPage.status === "AUTH") {
                  lastAuthErr = r.errorPage;
                  break;
                }
                continue;
              }
              chosen = { ...r, opt };
              if (r.all.length > 0) break;
            }
            if (lastAuthErr) {
              return new Response(
                JSON.stringify({ ok: false, status: lastAuthErr.status, error: lastAuthErr.error }),
                { status: lastAuthErr.httpStatus, headers: lbHeaders }
              );
            }
            if (chosen) {
              const records = chosen.all.length > maxNum ? chosen.all.slice(chosen.all.length - maxNum) : chosen.all;
              return new Response(
                JSON.stringify({
                  ok: true,
                  status: "OK",
                  count: records.length,
                  totalFetched: chosen.all.length,
                  maxLogId: chosen.maxLogId,
                  dateFilter: `${fromDate} to ${toDate}`,
                  truncated: chosen.truncated,
                  records,
                }),
                { status: 200, headers: lbHeaders }
              );
            }
          }

          if (!wantNewest) {
            const page = await fetchPage(Math.min(500, maxNum), afterId, "");
            if (!page.ok) {
              return new Response(
                JSON.stringify({ ok: false, status: page.status, error: page.error }),
                { status: page.httpStatus, headers: lbHeaders }
              );
            }
            return new Response(
              JSON.stringify({
                ok: true,
                status: "OK",
                count: page.records.length,
                totalFetched: page.records.length,
                maxLogId: Math.max(afterId, page.maxLogId),
                truncated: false,
                records: page.records,
              }),
              { status: 200, headers: lbHeaders }
            );
          }

          const r = await paginateQuery("", 10, 6000);
          if (!r.ok) {
            return new Response(
              JSON.stringify({ ok: false, status: r.errorPage.status, error: r.errorPage.error }),
              { status: r.errorPage.httpStatus, headers: lbHeaders }
            );
          }
          const records = r.all.length > maxNum ? r.all.slice(r.all.length - maxNum) : r.all;
          return new Response(
            JSON.stringify({
              ok: true,
              status: "OK",
              count: records.length,
              totalFetched: r.all.length,
              maxLogId: r.maxLogId,
              truncated: r.truncated,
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
