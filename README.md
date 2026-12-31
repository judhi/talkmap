# TalkMap v3 — BrandMeister DMR & D-STAR Monitor

Real-time amateur radio activity monitor for **BrandMeister DMR** and **D-STAR (`REF030C`)** with interactive flat world map and 3D globe layouts, QRZ profile enrichment, weather & local time display, callsign alerts, inline Hoseline audio, and Net Control Station (`ncs.html`) mode.

---

## What's New in v3

### Pinned "Working" QSO Card
- **Pin any station during a QSO** by clicking or tapping the operator's name on the Hero card or in the Primary / Secondary last-heard lists. Tap another operator's name to switch immediately.
- **Persistent glowing border** (amber-gold on default themes, cyan on amber theme) that stays locked even after the station stops transmitting.
- **Live re-TX indicator**: when your pinned station keys up again, the card pulses with a live TX glow and displays an `ON AIR` badge while keeping live metadata in sync.
- **Compact, same-width layout**: matches the exact width of the Hero card across desktop, laptop, 2K/4K, and mobile screens while using a tighter, shorter height.
- **Top-middle close button**: floating circular `×` button centered on the top edge of the card to unpin cleanly without crowding the interior.
- **At-a-glance details**:
  - Top row: country flag, DMR/station ID with repeater/master (stripped of leading `M:`), live weather (°C/°F), and talkgroup pill.
  - Body row: QRZ operator photo (respects your Rounded Square / Circle photo frame setting with a clean fallback icon), clickable callsign linked to QRZ, name, address with distance & bearing, and local clock with date & timezone.
  - **Bottom-aligned baseline**: photo, address line, and local date/timezone sit flush along the bottom edge.
- **Consistent on vertical/portrait screens**: uses the exact same two-row Working card layout on mobile portrait viewports, automatically trimming the bottom list panel height (`clamp(175px, 26dvh, 265px)`) so the map/globe remains clearly visible above it.
- **Smart map/globe dot framing**: when both Hero and Working cards are visible on landscape displays, the station dot anchors vertically to the bottom edge of the Hero card.

### Built-in `REF030C` D-STAR Channel
- Added **`REF030C`** as a built-in, locked, non-removable channel alongside BrandMeister DMR talkgroups.
- Fetches and caches last-heard data from `ref030.dstargateway.org` (8-second cache) via `/api/ref030` (local Express) or `/ref030` (Cloudflare Worker), including GPS link parsing and automatic D-STAR suffix stripping (e.g., `KE2BCX H` → `KE2BCX`) for accurate QRZ lookups.
- Hoseline audio button automatically disables gracefully when `REF030C` is selected (since Hoseline is BrandMeister DMR only).

### Visual Refinements
- Increased maximum operator photo size on the map/globe marker overlay by **+20 px** (`140px` standard / `172px` 2K / `208px` 4K).
- Removed the redundant top-middle callsign badge from the header bar for a cleaner workspace.
- **QRZ-first lookup optimization (Phase 1)**: Expanded the QRZ XML proxy (`worker.js` and `server.js`) to extract `lat`, `lon` (with Maidenhead `grid` fallback), `addr2`, `state`, `country`, `land`, `ccode`, `dxcc`, `TimeZone`, `GMTOffset`, `cqzone`, `ituzone`, and `moddate` in the same cached call. TalkMap now uses QRZ as primary (with country-radius sanity check), falls back to HamDB only when QRZ misses or lacks coordinates, delays prefix weather briefly so Open-Meteo is called once at the exact location, and persists QRZ lookups in `localStorage` with TTL.
- **BYOAK QRZ Logbook relay & Settings (Phase 2)**: Added stateless pass-through routes (`POST /logbook/status`, `/logbook/fetch`, `/logbook/insert` — `DELETE` intentionally disabled) on both `worker.js` and `server.js` using `X-QRZ-Logbook-Key` (never stored or logged server-side). Added an optional **QRZ Logbook** section in Settings with a **"Remember key on this device"** toggle and strict verification gating: logbook defaults and UI elements remain hidden until a live `STATUS=OK` check succeeds.
- **QRZ Logbook Worked Before sync (Phase 3)**: After a live `STATUS=OK` verification, TalkMap incrementally syncs your QRZ Logbook via `AFTERLOGID` pagination into local browser `IndexedDB` (`talkmap_logbook_v1`) with `Sync` and `Full` refresh controls inside the verified Settings panel. Subtle `✓` (worked before) and `NEW` badges appear on the Hero card, Working card, and Primary/Secondary history rows — strictly hidden until verified and synced.
- **Click/touch-to-copy DMR ID**: Clicking or tapping the numeric DMR ID on the Hero or Working card copies only the digits (with brief `"Copied <id>"` feedback and clipboard fallback) for all users.
- **QRZ Quick Logger & ADIF Export (Phase 4)**: Adds a strictly gated `Log` button on the Working card opening an `ncs.html`-inspired confirmation modal with 5-bar VU-meter LED RST selectors (`51`–`59`), editable UTC date/time, configurable defaults (band, mode/auto DMR & D-STAR, freq, power, default RST Sent/Rcvd), non-blocking duplicate/worked-before alerts, instant local `IndexedDB` badge updates on success, an offline pending retry queue, and an ADIF (`.adi`) / CSV (`.csv`) export modal with checkbox-guarded local clear.
- **NCS Mode QRZ Logbook integration (`ncs.html` v2.3)**: Adds a cog icon on the config button, local time beside UTC, and the session timer below weather. Includes a completely isolated BYOAK QRZ Logbook API key, defaults, and 24-hour same-comment net duplicate check (no lifetime worked-before clutter), configurable auto-log on confirm or manual batch upload (`Upload QRZ`), per-row status & retry, helper text explaining what the QRZ key unlocks (also added to main TalkMap Settings), upgraded ADIF 3.1.4 / formula-safe CSV export, and HTML escaping on dynamic rows.
- **QRZ Logbook status parser fix**: Updated both `server.js` and `worker.js` to split any valid `KEY=` header field after separating `ADIF=`, preventing fields like `BOOK_NAME` from corrupting `RESULT=OK`. Also maps `OWNER` as a fallback callsign and shows the connected logbook name and available counts in Settings and NCS Mode.
- Updated cache-busting query tokens across all entry points and layouts to `v37`.

---

## Core Features

- **Dual Map Layouts**: Flat World Map (`world-map-v2`) and Blue Globe (`globe-map-v2`), rendered with crisp vector world-atlas borders and animated station markers/photos.
- **Live Primary & Secondary Monitoring**: Filter one primary TG (or `REF030C`) plus optional secondary TGs with instant promotion to primary and live duration/ago counters.
- **Rich Operator Cards**: Country flag, DMR ID / master, clickable QRZ callsign, weather (°C/°F), local time with date & timezone offset, Maidenhead grid distance & bearing from your home grid.
- **Themes**: Dark, Blue, Slate, Amber, Green, Light, Bright, and Colorful.
- **Inline & Pop-Out Hoseline Audio**: Listen directly inside the app drawer or pop out BrandMeister Hoseline in a separate window.
- **Callsign Alerts**: Configure alerts from the header bell button (`callsign-alert.js`).
- **Net Control Station Mode**: Dedicated `ncs.html` companion console for net check-ins and management.
- **Embeddable Live SVG Card**: `/live-card.svg?tg=91&title=TalkMap%20Live` generates a live status banner suitable for QRZ bio pages (bypasses iframe sandbox restrictions).

---

## Local Development

### Prerequisites
- Node.js 18+

### Setup & Run
1. Install dependencies:
   ```bash
   npm install
   ```
2. Optional: configure QRZ XML credentials as environment variables (do not commit secrets):
   - `QRZ_USER` — your QRZ XML username
   - `QRZ_PASS` — your QRZ XML password
3. Start the Express server (default port `3000`):
   ```bash
   npm start
   ```
4. Check syntax:
   ```bash
   npm run lint
   ```

### Express Proxy Routes (`server.js`)
| Route | Description |
| :--- | :--- |
| `GET /api/qrz?call=...` | Cached (7-day) QRZ XML profile lookup proxy |
| `GET /api/ref030?module=C` | Cached (8-second) `REF030` D-STAR last-heard JSON proxy |
| `GET /live-card.svg?tg=91&title=...` | Live BrandMeister SVG status badge |
| `POST /admin/purge-qrz` | Owner-only QRZ cache purge (requires `ADMIN_CACHE_KEY` header) |

---

## Cloudflare Worker Deployment (`worker.js`)

For static hosting (such as GitHub Pages at `https://judhi.github.io`), deploy `worker.js` using Wrangler (`wrangler.jsonc`):

- Routes:
  - `GET /ref030?module=C` — Edge-cached (8s) `REF030` D-STAR JSON proxy
  - `GET /live-card.svg?tg=91&title=...` — Live SVG card for QRZ bios
  - `POST /admin/purge-qrz` — Owner-only QRZ photo cache purge (fail-closed unless `ADMIN_CACHE_KEY` secret is set)
  - Default route — QRZ XML lookup proxy (requires `QRZ_USER` and `QRZ_PASS` Worker secrets)

> **Note:** After pulling v3 updates, redeploy `worker.js` to Cloudflare Workers so the `/ref030` and `/admin/purge-qrz` endpoints are live in production.

### Owner-Only Photo Cache Purge

Set a private secret on your Worker (`npx wrangler secret put ADMIN_CACHE_KEY`) or in your local environment (`ADMIN_CACHE_KEY`). There is no public purge UI in TalkMap.

**Clear and immediately re-fetch one callsign's photo** (stamps a fresh `?v=` token on the returned image URL so browsers bypass stale CDN copies):
```bash
curl -X POST "https://talkmap.judhi.workers.dev/admin/purge-qrz" \
  -H "Authorization: Bearer YOUR_ADMIN_CACHE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"call":"A65IV"}'
```
Add `"refetch":false` to delete the entry without querying QRZ immediately.

**Clear all cached photos:**
```bash
curl -X POST "https://talkmap.judhi.workers.dev/admin/purge-qrz" \
  -H "Authorization: Bearer YOUR_ADMIN_CACHE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"scope":"all"}'
```
For instant global clearing across every Cloudflare region simultaneously, bind an optional `TALKMAP_META` KV namespace to the Worker or use **Cloudflare Dashboard → Caching → Purge Cache → Purge Everything**. Hard-refresh your browser tab (or unpin/re-pin the Working card) to clear your local copy.

---

## Configuration (`config.json`)

Default talkgroups, directory presets, layouts, themes, BrandMeister Socket.IO endpoint, and default Maidenhead home grid are configured in `config.json` and can be customized at runtime from the in-app settings dialog (persisted in `localStorage`).

---

## Project Structure

```text
├── index.html               # App entry point & asset loader (v37)
├── core-v2.js               # Thin boot & Shadow DOM layout loader
├── services.js              # BrandMeister Socket.IO, REF030C, QRZ, weather, state store & pinning
├── components.js            # UI shell, Hero & Working cards, lists, TG picker, settings, Hoseline drawer
├── marker-overlay.js        # Map/globe photo & marker overlay
├── callsign-alert.js        # Callsign alert configuration & notifications
├── themes.css               # Design tokens & theme palettes
├── layout-base.css          # Responsive layout rules (desktop, laptop, 2K/4K, portrait)
├── layouts/
│   ├── world-map-v2.htm     # Flat world map layout
│   └── globe-map-v2.htm     # 3D globe layout
├── ncs.html                 # Net Control Station mode
├── config.json              # Default channels, TG directory, layouts & themes
├── server.js                # Local Express server & proxy endpoints
├── worker.js                # Cloudflare Worker proxy (QRZ, /ref030, /live-card.svg)
└── wrangler.jsonc           # Cloudflare Worker configuration
```
