/* ==========================================================================
   TalkMap Services Module (v2 isolated namespace)
   Sections:
1. CONFIG & STORAGE
2. GEO & MAIDENHEAD
3. RADIOID + HAMDB + OPEN-METEO + QRZ CACHES
4. STORE (PRIMARY + SECONDARY TG ROUTING)
5. BRANDMEISTER HOSE CLIENT
   ========================================================================== */

(function () {
  'use strict';

  // =========================================================================
  // 1. CONFIG & STORAGE
  // =========================================================================
  const LS = {
    homeGrid: 'talkmap_home_grid_v1',
    myCallsign: 'talkmap_my_callsign_v1',
    channels: 'talkmap_channels_v1',
    primaryTg: 'talkmap_primary_tg_v1',
    primaryHistory: 'talkmap_primary_history_v1',
    secondaryTgs: 'talkmap_secondary_tgs_v1',
    secondaryHistory: 'talkmap_secondary_history_v1',
    theme: 'talkmap_theme_v1',
    layout: 'talkmap_layout_v1',
    photoFrame: 'talkmap_photo_frame_v1',
    idCache: 'talkmap_radioid_cache_v1',
    geoCache: 'talkmap_hamdb_cache_v1',
    worldMap: 'webtion_world_110m_v1'
  };

  const SEC_HIST_MAX_AGE_MS = 6 * 60 * 60 * 1000; // 6 hours

  const DEFAULT_CONFIG = {
    appName: 'TalkMap',
    myCallsign: 'A65IV',
    homeGrid: 'LL75NB',
    defaultLayout: 'world-map',
    defaultTheme: 'dark',
    themes: ['dark', 'bright', 'light', 'slate', 'blue', 'amber', 'green', 'colorful', 'grayscale'],
    socketUrl: 'https://api.brandmeister.network',
    socketPath: '/lh/socket.io',
    watchdogMs: 180000,
    maxPrimaryHistory: 15,
    maxSecondaryHistory: 12,
    worldAtlasUrl: 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json',
    channels: [
      { id: '91', label: 'WW 91', tg: '91' },
      { id: '424', label: 'UAE 424', tg: '424' },
      { id: '510', label: 'IDN 510', tg: '510' }
    ],
    tgDirectory: []
  };

  function latLonToMaidenhead(lat, lon) {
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
      A.charAt(fLon) +
      A.charAt(fLat) +
      String(sLon) +
      String(sLat) +
      A.charAt(subLon) +
      A.charAt(subLat)
    );
  }

  function lsGet(key, fallback = null) {
    try {
      const v = localStorage.getItem(key);
      return v !== null ? v : fallback;
    } catch {
      return fallback;
    }
  }
  function lsSet(key, val) {
    try { localStorage.setItem(key, val); } catch {}
  }
  function ssGet(key, fallback = null) {
    try {
      const v = sessionStorage.getItem(key);
      return v !== null ? v : fallback;
    } catch {
      return fallback;
    }
  }
  function ssSet(key, val) {
    try { sessionStorage.setItem(key, val); } catch {}
  }
  function normalizeTg(val) {
    const d = String(val ?? '').replace(/\D+/g, '');
    return d ? String(Number(d)) : '';
  }
  function isValidCallsign(cs) {
    const s = String(cs || '').trim().toUpperCase();
    return Boolean(s && s !== 'UNKNOWN' && !/^(ID|TG)\s+\d+$/.test(s));
  }

  // =========================================================================
  // 2. GEO & MAIDENHEAD
  // =========================================================================
  const PREFIX_GEO = {
    // --- Middle East & Gulf ---
    'A6': [25.2, 55.3, 'ae', 'United Arab Emirates'],
    'A7': [25.3, 51.5, 'qa', 'Qatar'],
    'A9': [26.2, 50.6, 'bh', 'Bahrain'],
    'A4': [23.6, 58.4, 'om', 'Oman'],
    'HZ': [24.7, 46.7, 'sa', 'Saudi Arabia'],
    '7Z': [24.7, 46.7, 'sa', 'Saudi Arabia'],
    '8Z': [24.7, 46.7, 'sa', 'Saudi Arabia'],
    '9K': [29.4, 48.0, 'kw', 'Kuwait'],
    'JY': [31.9, 35.9, 'jo', 'Jordan'],
    'OD': [33.9, 35.5, 'lb', 'Lebanon'],
    'YI': [33.3, 44.4, 'iq', 'Iraq'],
    'EP': [35.7, 51.4, 'ir', 'Iran'],
    'EQ': [35.7, 51.4, 'ir', 'Iran'],
    '4X': [32.1, 34.8, 'il', 'Israel'],
    '4Z': [32.1, 34.8, 'il', 'Israel'],
    'SU': [30.0, 31.2, 'eg', 'Egypt'],
    'TA': [39.9, 32.8, 'tr', 'Turkey'],
    'TB': [39.9, 32.8, 'tr', 'Turkey'],
    'TC': [39.9, 32.8, 'tr', 'Turkey'],
    'YM': [39.9, 32.8, 'tr', 'Turkey'],
    '5B': [35.2, 33.4, 'cy', 'Cyprus'],
    'C4': [35.2, 33.4, 'cy', 'Cyprus'],
    'H2': [35.2, 33.4, 'cy', 'Cyprus'],

    // --- Southeast Asia & South Asia ---
    'YB': [-6.2, 106.8, 'id', 'Indonesia'],
    'YC': [-7.2, 112.7, 'id', 'Indonesia'],
    'YD': [-6.9, 107.6, 'id', 'Indonesia'],
    'YE': [-6.2, 106.8, 'id', 'Indonesia'],
    'YF': [-6.2, 106.8, 'id', 'Indonesia'],
    'YG': [-6.2, 106.8, 'id', 'Indonesia'],
    'YH': [-6.2, 106.8, 'id', 'Indonesia'],
    '9M': [3.1, 101.7, 'my', 'Malaysia'],
    '9W': [3.1, 101.7, 'my', 'Malaysia'],
    '9M6': [5.9, 116.1, 'my', 'Malaysia (East)'],
    '9M8': [1.5, 110.3, 'my', 'Malaysia (East)'],
    '9V': [1.35, 103.8, 'sg', 'Singapore'],
    'V8': [4.9, 114.9, 'bn', 'Brunei'],
    'DU': [14.6, 121.0, 'ph', 'Philippines'],
    'DV': [14.6, 121.0, 'ph', 'Philippines'],
    'DW': [14.6, 121.0, 'ph', 'Philippines'],
    'DX': [14.6, 121.0, 'ph', 'Philippines'],
    'DY': [14.6, 121.0, 'ph', 'Philippines'],
    'DZ': [14.6, 121.0, 'ph', 'Philippines'],
    '4F': [14.6, 121.0, 'ph', 'Philippines'],
    'HS': [13.7, 100.5, 'th', 'Thailand'],
    'E2': [13.7, 100.5, 'th', 'Thailand'],
    'XV': [21.0, 105.8, 'vn', 'Vietnam'],
    '3W': [21.0, 105.8, 'vn', 'Vietnam'],
    'XU': [11.6, 104.9, 'kh', 'Cambodia'],
    'XW': [18.0, 102.6, 'la', 'Laos'],
    'XZ': [16.8, 96.2, 'mm', 'Myanmar'],
    'VU': [20.6, 78.9, 'in', 'India'],
    'AT': [20.6, 78.9, 'in', 'India'],
    'AU': [20.6, 78.9, 'in', 'India'],
    'AP': [33.7, 73.1, 'pk', 'Pakistan'],
    'S2': [23.8, 90.4, 'bd', 'Bangladesh'],
    '4S': [6.9, 79.9, 'lk', 'Sri Lanka'],
    '9N': [27.7, 85.3, 'np', 'Nepal'],
    '8Q': [4.2, 73.5, 'mv', 'Maldives'],

    // --- East Asia ---
    'JA': [35.7, 139.7, 'jp', 'Japan'],
    'JE': [35.7, 139.7, 'jp', 'Japan'],
    'JF': [35.7, 139.7, 'jp', 'Japan'],
    'JG': [35.7, 139.7, 'jp', 'Japan'],
    'JH': [35.7, 139.7, 'jp', 'Japan'],
    'JI': [35.7, 139.7, 'jp', 'Japan'],
    'JJ': [35.7, 139.7, 'jp', 'Japan'],
    'JK': [35.7, 139.7, 'jp', 'Japan'],
    'JL': [35.7, 139.7, 'jp', 'Japan'],
    'JM': [35.7, 139.7, 'jp', 'Japan'],
    'JN': [35.7, 139.7, 'jp', 'Japan'],
    'JO': [35.7, 139.7, 'jp', 'Japan'],
    'JP': [35.7, 139.7, 'jp', 'Japan'],
    'JQ': [35.7, 139.7, 'jp', 'Japan'],
    'JR': [35.7, 139.7, 'jp', 'Japan'],
    'JS': [35.7, 139.7, 'jp', 'Japan'],
    '7J': [35.7, 139.7, 'jp', 'Japan'],
    '7K': [35.7, 139.7, 'jp', 'Japan'],
    '7L': [35.7, 139.7, 'jp', 'Japan'],
    '7M': [35.7, 139.7, 'jp', 'Japan'],
    '7N': [35.7, 139.7, 'jp', 'Japan'],
    'HL': [37.5, 127.0, 'kr', 'South Korea'],
    'DS': [37.5, 127.0, 'kr', 'South Korea'],
    'DT': [37.5, 127.0, 'kr', 'South Korea'],
    '6K': [37.5, 127.0, 'kr', 'South Korea'],
    '6L': [37.5, 127.0, 'kr', 'South Korea'],
    '6M': [37.5, 127.0, 'kr', 'South Korea'],
    '6N': [37.5, 127.0, 'kr', 'South Korea'],
    'BY': [31.2, 121.5, 'cn', 'China'],
    'BA': [39.9, 116.4, 'cn', 'China'],
    'BD': [31.2, 121.5, 'cn', 'China'],
    'BG': [23.1, 113.3, 'cn', 'China'],
    'BH': [31.2, 121.5, 'cn', 'China'],
    'BI': [39.9, 116.4, 'cn', 'China'],
    'BT': [39.9, 116.4, 'cn', 'China'],
    'BV': [25.0, 121.5, 'tw', 'Taiwan'],
    'BM': [25.0, 121.5, 'tw', 'Taiwan'],
    'BN': [25.0, 121.5, 'tw', 'Taiwan'],
    'BO': [25.0, 121.5, 'tw', 'Taiwan'],
    'BP': [25.0, 121.5, 'tw', 'Taiwan'],
    'BQ': [25.0, 121.5, 'tw', 'Taiwan'],
    'BU': [25.0, 121.5, 'tw', 'Taiwan'],
    'BX': [25.0, 121.5, 'tw', 'Taiwan'],
    'VR': [22.3, 114.2, 'hk', 'Hong Kong'],
    'XX': [22.2, 113.5, 'mo', 'Macau'],
    'JT': [47.9, 106.9, 'mn', 'Mongolia'],

    // --- Oceania ---
    'VK': [-33.9, 151.2, 'au', 'Australia'],
    'ZL': [-36.8, 174.8, 'nz', 'New Zealand'],
    'ZM': [-36.8, 174.8, 'nz', 'New Zealand'],
    'P2': [-9.4, 147.2, 'pg', 'Papua New Guinea'],
    '3D2': [-18.1, 178.4, 'fj', 'Fiji'],
    'FK': [-22.3, 166.5, 'nc', 'New Caledonia'],
    'FO': [-17.5, -149.6, 'pf', 'French Polynesia'],

    // --- United Kingdom & Ireland ---
    'G':  [51.5, -0.1, 'gb', 'United Kingdom'],
    'M':  [52.5, -1.9, 'gb', 'United Kingdom'],
    '2E': [51.5, -0.1, 'gb', 'United Kingdom'],
    '2W': [51.5, -3.2, 'gb', 'Wales'],
    '2M': [55.9, -3.2, 'gb', 'Scotland'],
    '2I': [54.6, -5.9, 'gb', 'Northern Ireland'],
    '2D': [54.2, -4.5, 'im', 'Isle of Man'],
    '2J': [49.2, -2.1, 'je', 'Jersey'],
    '2U': [49.5, -2.6, 'gg', 'Guernsey'],
    'GI': [54.6, -5.9, 'gb', 'Northern Ireland'],
    'MI': [54.6, -5.9, 'gb', 'Northern Ireland'],
    'GM': [55.9, -3.2, 'gb', 'Scotland'],
    'MM': [55.9, -3.2, 'gb', 'Scotland'],
    'GW': [51.5, -3.2, 'gb', 'Wales'],
    'MW': [51.5, -3.2, 'gb', 'Wales'],
    'GD': [54.2, -4.5, 'im', 'Isle of Man'],
    'MD': [54.2, -4.5, 'im', 'Isle of Man'],
    'GJ': [49.2, -2.1, 'je', 'Jersey'],
    'MJ': [49.2, -2.1, 'je', 'Jersey'],
    'GU': [49.5, -2.6, 'gg', 'Guernsey'],
    'MU': [49.5, -2.6, 'gg', 'Guernsey'],
    'EI': [53.3, -6.2, 'ie', 'Ireland'],
    'EJ': [53.3, -6.2, 'ie', 'Ireland'],

    // --- Western & Central Europe ---
    'F':  [48.8, 2.3, 'fr', 'France'],
    'TM': [48.8, 2.3, 'fr', 'France'],
    'EA': [40.4, -3.7, 'es', 'Spain'],
    'EB': [40.4, -3.7, 'es', 'Spain'],
    'EC': [40.4, -3.7, 'es', 'Spain'],
    'ED': [40.4, -3.7, 'es', 'Spain'],
    'EE': [40.4, -3.7, 'es', 'Spain'],
    'EF': [40.4, -3.7, 'es', 'Spain'],
    'EG': [40.4, -3.7, 'es', 'Spain'],
    'EH': [40.4, -3.7, 'es', 'Spain'],
    'AM': [40.4, -3.7, 'es', 'Spain'],
    'AO': [40.4, -3.7, 'es', 'Spain'],
    'EA8': [28.1, -15.4, 'es', 'Canary Islands'],
    'EA6': [39.6, 2.7, 'es', 'Balearic Islands'],
    'CT': [38.7, -9.1, 'pt', 'Portugal'],
    'CS': [38.7, -9.1, 'pt', 'Portugal'],
    'CR': [38.7, -9.1, 'pt', 'Portugal'],
    'CU': [37.7, -25.7, 'pt', 'Azores'],
    'CT3': [32.7, -16.9, 'pt', 'Madeira'],
    'C3': [42.5, 1.5, 'ad', 'Andorra'],
    'ZB2': [36.1, -5.4, 'gi', 'Gibraltar'],
    'DL': [51.1, 10.4, 'de', 'Germany'],
    'DA': [51.1, 10.4, 'de', 'Germany'],
    'DB': [51.1, 10.4, 'de', 'Germany'],
    'DC': [51.1, 10.4, 'de', 'Germany'],
    'DD': [51.1, 10.4, 'de', 'Germany'],
    'DE': [51.1, 10.4, 'de', 'Germany'],
    'DF': [51.1, 10.4, 'de', 'Germany'],
    'DG': [51.1, 10.4, 'de', 'Germany'],
    'DH': [51.1, 10.4, 'de', 'Germany'],
    'DI': [51.1, 10.4, 'de', 'Germany'],
    'DJ': [51.1, 10.4, 'de', 'Germany'],
    'DK': [51.1, 10.4, 'de', 'Germany'],
    'DM': [51.1, 10.4, 'de', 'Germany'],
    'DN': [51.1, 10.4, 'de', 'Germany'],
    'DO': [51.1, 10.4, 'de', 'Germany'],
    'DP': [51.1, 10.4, 'de', 'Germany'],
    'DQ': [51.1, 10.4, 'de', 'Germany'],
    'DR': [51.1, 10.4, 'de', 'Germany'],
    'PA': [52.1, 5.1, 'nl', 'Netherlands'],
    'PB': [52.1, 5.1, 'nl', 'Netherlands'],
    'PC': [52.1, 5.1, 'nl', 'Netherlands'],
    'PD': [52.1, 5.1, 'nl', 'Netherlands'],
    'PE': [52.1, 5.1, 'nl', 'Netherlands'],
    'PF': [52.1, 5.1, 'nl', 'Netherlands'],
    'PG': [52.1, 5.1, 'nl', 'Netherlands'],
    'PH': [52.1, 5.1, 'nl', 'Netherlands'],
    'PI': [52.1, 5.1, 'nl', 'Netherlands'],
    'ON': [50.8, 4.3, 'be', 'Belgium'],
    'OO': [50.8, 4.3, 'be', 'Belgium'],
    'OP': [50.8, 4.3, 'be', 'Belgium'],
    'OQ': [50.8, 4.3, 'be', 'Belgium'],
    'OR': [50.8, 4.3, 'be', 'Belgium'],
    'OS': [50.8, 4.3, 'be', 'Belgium'],
    'OT': [50.8, 4.3, 'be', 'Belgium'],
    'LX': [49.6, 6.1, 'lu', 'Luxembourg'],
    'I':  [41.9, 12.5, 'it', 'Italy'],
    'IK': [41.9, 12.5, 'it', 'Italy'],
    'IU': [41.9, 12.5, 'it', 'Italy'],
    'IW': [41.9, 12.5, 'it', 'Italy'],
    'IZ': [41.9, 12.5, 'it', 'Italy'],
    'IS': [40.1, 9.0, 'it', 'Sardinia'],
    'IT': [37.6, 14.0, 'it', 'Sicily'],
    'T7': [43.9, 12.5, 'sm', 'San Marino'],
    '9H': [35.9, 14.5, 'mt', 'Malta'],
    'HB': [46.9, 7.4, 'ch', 'Switzerland'],
    'HB0': [47.1, 9.5, 'li', 'Liechtenstein'],
    'OE': [47.5, 14.5, 'at', 'Austria'],
    'SP': [52.2, 21.0, 'pl', 'Poland'],
    'SO': [52.2, 21.0, 'pl', 'Poland'],
    'SQ': [52.2, 21.0, 'pl', 'Poland'],
    'SN': [52.2, 21.0, 'pl', 'Poland'],
    'HF': [52.2, 21.0, 'pl', 'Poland'],
    '3Z': [52.2, 21.0, 'pl', 'Poland'],
    'OK': [50.1, 14.4, 'cz', 'Czechia'],
    'OL': [50.1, 14.4, 'cz', 'Czechia'],
    'OM': [48.1, 17.1, 'sk', 'Slovakia'],
    'HA': [47.5, 19.0, 'hu', 'Hungary'],
    'HG': [47.5, 19.0, 'hu', 'Hungary'],

    // --- Nordic & Baltic ---
    'SM': [59.3, 18.1, 'se', 'Sweden'],
    'SA': [59.3, 18.1, 'se', 'Sweden'],
    'SB': [59.3, 18.1, 'se', 'Sweden'],
    'SC': [59.3, 18.1, 'se', 'Sweden'],
    'SD': [59.3, 18.1, 'se', 'Sweden'],
    'SE': [59.3, 18.1, 'se', 'Sweden'],
    'SF': [59.3, 18.1, 'se', 'Sweden'],
    'SG': [59.3, 18.1, 'se', 'Sweden'],
    'SH': [59.3, 18.1, 'se', 'Sweden'],
    'SI': [59.3, 18.1, 'se', 'Sweden'],
    'SJ': [59.3, 18.1, 'se', 'Sweden'],
    'SK': [59.3, 18.1, 'se', 'Sweden'],
    'SL': [59.3, 18.1, 'se', 'Sweden'],
    'OH': [60.2, 24.9, 'fi', 'Finland'],
    'OG': [60.2, 24.9, 'fi', 'Finland'],
    'OI': [60.2, 24.9, 'fi', 'Finland'],
    'OH0': [60.1, 20.0, 'ax', 'Åland Islands'],
    'LA': [59.9, 10.7, 'no', 'Norway'],
    'LB': [59.9, 10.7, 'no', 'Norway'],
    'LC': [59.9, 10.7, 'no', 'Norway'],
    'LD': [59.9, 10.7, 'no', 'Norway'],
    'LE': [59.9, 10.7, 'no', 'Norway'],
    'LF': [59.9, 10.7, 'no', 'Norway'],
    'OZ': [55.7, 12.6, 'dk', 'Denmark'],
    'OU': [55.7, 12.6, 'dk', 'Denmark'],
    'OV': [55.7, 12.6, 'dk', 'Denmark'],
    'OW': [55.7, 12.6, 'dk', 'Denmark'],
    '5P': [55.7, 12.6, 'dk', 'Denmark'],
    '5Q': [55.7, 12.6, 'dk', 'Denmark'],
    'OY': [62.0, -6.8, 'fo', 'Faroe Islands'],
    'OX': [64.2, -51.7, 'gl', 'Greenland'],
    'TF': [64.1, -21.9, 'is', 'Iceland'],
    'ES': [59.4, 24.7, 'ee', 'Estonia'],
    'YL': [56.9, 24.1, 'lv', 'Latvia'],
    'LY': [54.7, 25.3, 'lt', 'Lithuania'],

    // --- Eastern Europe, Balkans & CIS ---
    'SV': [38.0, 23.7, 'gr', 'Greece'],
    'SW': [38.0, 23.7, 'gr', 'Greece'],
    'SX': [38.0, 23.7, 'gr', 'Greece'],
    'SY': [38.0, 23.7, 'gr', 'Greece'],
    'SZ': [38.0, 23.7, 'gr', 'Greece'],
    'SV9': [35.2, 24.9, 'gr', 'Crete'],
    'S5': [46.1, 14.5, 'si', 'Slovenia'],
    '9A': [45.8, 16.0, 'hr', 'Croatia'],
    'E7': [43.9, 18.4, 'ba', 'Bosnia & Herzegovina'],
    'YU': [44.8, 20.5, 'rs', 'Serbia'],
    'YT': [44.8, 20.5, 'rs', 'Serbia'],
    '4O': [42.4, 19.3, 'me', 'Montenegro'],
    'Z3': [42.0, 21.4, 'mk', 'North Macedonia'],
    'ZA': [41.3, 19.8, 'al', 'Albania'],
    'LZ': [42.7, 23.3, 'bg', 'Bulgaria'],
    'YO': [44.4, 26.1, 'ro', 'Romania'],
    'YP': [44.4, 26.1, 'ro', 'Romania'],
    'YQ': [44.4, 26.1, 'ro', 'Romania'],
    'YR': [44.4, 26.1, 'ro', 'Romania'],
    'ER': [47.0, 28.9, 'md', 'Moldova'],
    'UR': [50.4, 30.5, 'ua', 'Ukraine'],
    'US': [50.4, 30.5, 'ua', 'Ukraine'],
    'UT': [50.4, 30.5, 'ua', 'Ukraine'],
    'UV': [50.4, 30.5, 'ua', 'Ukraine'],
    'UW': [50.4, 30.5, 'ua', 'Ukraine'],
    'UX': [50.4, 30.5, 'ua', 'Ukraine'],
    'UY': [50.4, 30.5, 'ua', 'Ukraine'],
    'UZ': [50.4, 30.5, 'ua', 'Ukraine'],
    'EM': [50.4, 30.5, 'ua', 'Ukraine'],
    'EN': [50.4, 30.5, 'ua', 'Ukraine'],
    'EO': [50.4, 30.5, 'ua', 'Ukraine'],
    'EU': [53.9, 27.6, 'by', 'Belarus'],
    'EV': [53.9, 27.6, 'by', 'Belarus'],
    'EW': [53.9, 27.6, 'by', 'Belarus'],
    'UA': [55.7, 37.6, 'ru', 'Russia'],
    'UB': [55.7, 37.6, 'ru', 'Russia'],
    'UC': [55.7, 37.6, 'ru', 'Russia'],
    'UD': [55.7, 37.6, 'ru', 'Russia'],
    'UE': [55.7, 37.6, 'ru', 'Russia'],
    'UF': [55.7, 37.6, 'ru', 'Russia'],
    'UG': [55.7, 37.6, 'ru', 'Russia'],
    'UH': [55.7, 37.6, 'ru', 'Russia'],
    'UI': [55.7, 37.6, 'ru', 'Russia'],
    'RA': [55.7, 37.6, 'ru', 'Russia'],
    'RB': [55.7, 37.6, 'ru', 'Russia'],
    'RC': [55.7, 37.6, 'ru', 'Russia'],
    'RD': [55.7, 37.6, 'ru', 'Russia'],
    'RE': [55.7, 37.6, 'ru', 'Russia'],
    'RF': [55.7, 37.6, 'ru', 'Russia'],
    'RG': [55.7, 37.6, 'ru', 'Russia'],
    'RH': [55.7, 37.6, 'ru', 'Russia'],
    'RI': [55.7, 37.6, 'ru', 'Russia'],
    'RJ': [55.7, 37.6, 'ru', 'Russia'],
    'RK': [55.7, 37.6, 'ru', 'Russia'],
    'RL': [55.7, 37.6, 'ru', 'Russia'],
    'RM': [55.7, 37.6, 'ru', 'Russia'],
    'RN': [55.7, 37.6, 'ru', 'Russia'],
    'RO': [55.7, 37.6, 'ru', 'Russia'],
    'RP': [55.7, 37.6, 'ru', 'Russia'],
    'RQ': [55.7, 37.6, 'ru', 'Russia'],
    'RR': [55.7, 37.6, 'ru', 'Russia'],
    'RS': [55.7, 37.6, 'ru', 'Russia'],
    'RT': [55.7, 37.6, 'ru', 'Russia'],
    'RU': [55.7, 37.6, 'ru', 'Russia'],
    'RV': [55.7, 37.6, 'ru', 'Russia'],
    'RW': [55.7, 37.6, 'ru', 'Russia'],
    'RX': [55.7, 37.6, 'ru', 'Russia'],
    'RY': [55.7, 37.6, 'ru', 'Russia'],
    'RZ': [55.7, 37.6, 'ru', 'Russia'],
    '4L': [41.7, 44.8, 'ge', 'Georgia'],
    '4J': [40.4, 49.9, 'az', 'Azerbaijan'],
    'EK': [40.2, 44.5, 'am', 'Armenia'],
    'UN': [51.2, 71.4, 'kz', 'Kazakhstan'],
    'UP': [51.2, 71.4, 'kz', 'Kazakhstan'],
    'UQ': [51.2, 71.4, 'kz', 'Kazakhstan'],
    'UK': [41.3, 69.2, 'uz', 'Uzbekistan'],
    'EX': [42.9, 74.6, 'kg', 'Kyrgyzstan'],
    'EY': [38.6, 68.8, 'tj', 'Tajikistan'],

    // --- Africa ---
    'ZS': [-26.2, 28.0, 'za', 'South Africa'],
    'ZR': [-26.2, 28.0, 'za', 'South Africa'],
    'ZT': [-26.2, 28.0, 'za', 'South Africa'],
    'ZU': [-26.2, 28.0, 'za', 'South Africa'],
    'V5': [-22.6, 17.1, 'na', 'Namibia'],
    'A2': [-24.7, 25.9, 'bw', 'Botswana'],
    'Z2': [-17.8, 31.1, 'zw', 'Zimbabwe'],
    '5Z': [-1.3, 36.8, 'ke', 'Kenya'],
    '5H': [-6.8, 39.3, 'tz', 'Tanzania'],
    '5X': [0.3, 32.6, 'ug', 'Uganda'],
    '5N': [9.1, 7.5, 'ng', 'Nigeria'],
    '9G': [5.6, -0.2, 'gh', 'Ghana'],
    '6W': [14.7, -17.5, 'sn', 'Senegal'],
    'CN': [34.0, -6.8, 'ma', 'Morocco'],
    '7X': [36.8, 3.1, 'dz', 'Algeria'],
    '3V': [36.8, 10.2, 'tn', 'Tunisia'],
    '3B8': [-20.2, 57.5, 'mu', 'Mauritius'],
    'FR': [-20.9, 55.5, 're', 'Réunion'],
    '5R': [-18.9, 47.5, 'mg', 'Madagascar'],
    'ET': [9.0, 38.7, 'et', 'Ethiopia'],

    // --- North America & Caribbean ---
    'W':  [38.9, -77.0, 'us', 'United States'],
    'K':  [39.8, -98.6, 'us', 'United States'],
    'N':  [34.0, -118.2, 'us', 'United States'],
    'AA': [37.7, -122.4, 'us', 'United States'],
    'AB': [39.8, -98.6, 'us', 'United States'],
    'AC': [39.8, -98.6, 'us', 'United States'],
    'AD': [39.8, -98.6, 'us', 'United States'],
    'AE': [39.8, -98.6, 'us', 'United States'],
    'AF': [39.8, -98.6, 'us', 'United States'],
    'AG': [39.8, -98.6, 'us', 'United States'],
    'AI': [39.8, -98.6, 'us', 'United States'],
    'AJ': [39.8, -98.6, 'us', 'United States'],
    'AK': [39.8, -98.6, 'us', 'United States'],
    'AL': [61.2, -149.9, 'us', 'Alaska'],
    'KL': [61.2, -149.9, 'us', 'Alaska'],
    'NL': [61.2, -149.9, 'us', 'Alaska'],
    'WL': [61.2, -149.9, 'us', 'Alaska'],
    'AH': [21.3, -157.8, 'us', 'Hawaii'],
    'KH': [21.3, -157.8, 'us', 'Hawaii'],
    'NH': [21.3, -157.8, 'us', 'Hawaii'],
    'WH': [21.3, -157.8, 'us', 'Hawaii'],
    'KP4': [18.4, -66.1, 'pr', 'Puerto Rico'],
    'NP4': [18.4, -66.1, 'pr', 'Puerto Rico'],
    'WP4': [18.4, -66.1, 'pr', 'Puerto Rico'],
    'VE': [45.4, -75.7, 'ca', 'Canada'],
    'VA': [43.6, -79.4, 'ca', 'Canada'],
    'VO': [47.6, -52.7, 'ca', 'Canada'],
    'VY': [46.2, -63.1, 'ca', 'Canada'],
    'CF': [45.4, -75.7, 'ca', 'Canada'],
    'CG': [45.4, -75.7, 'ca', 'Canada'],
    'XE': [19.4, -99.1, 'mx', 'Mexico'],
    'XF': [19.4, -99.1, 'mx', 'Mexico'],
    '4A': [19.4, -99.1, 'mx', 'Mexico'],
    '4B': [19.4, -99.1, 'mx', 'Mexico'],
    '4C': [19.4, -99.1, 'mx', 'Mexico'],
    'CO': [23.1, -82.4, 'cu', 'Cuba'],
    'CM': [23.1, -82.4, 'cu', 'Cuba'],
    'HI': [18.5, -69.9, 'do', 'Dominican Republic'],
    '6Y': [18.0, -76.8, 'jm', 'Jamaica'],
    'C6': [25.0, -77.3, 'bs', 'Bahamas'],
    'VP9': [32.3, -64.8, 'bm', 'Bermuda'],
    '8P': [13.1, -59.6, 'bb', 'Barbados'],
    '9Y': [10.7, -61.5, 'tt', 'Trinidad & Tobago'],
    'P4': [12.5, -70.0, 'aw', 'Aruba'],
    'PJ2': [12.2, -69.0, 'cw', 'Curaçao'],
    'TI': [9.9, -84.1, 'cr', 'Costa Rica'],
    'HP': [9.0, -79.5, 'pa', 'Panama'],
    'HR': [14.1, -87.2, 'hn', 'Honduras'],
    'YS': [13.7, -89.2, 'sv', 'El Salvador'],
    'YN': [12.1, -86.3, 'ni', 'Nicaragua'],
    'TG': [14.6, -90.5, 'gt', 'Guatemala'],
    'V3': [17.2, -88.5, 'bz', 'Belize'],

    // --- South America ---
    'PP': [-23.5, -46.6, 'br', 'Brazil'],
    'PQ': [-23.5, -46.6, 'br', 'Brazil'],
    'PR': [-23.5, -46.6, 'br', 'Brazil'],
    'PS': [-23.5, -46.6, 'br', 'Brazil'],
    'PT': [-23.5, -46.6, 'br', 'Brazil'],
    'PU': [-23.5, -46.6, 'br', 'Brazil'],
    'PV': [-23.5, -46.6, 'br', 'Brazil'],
    'PW': [-23.5, -46.6, 'br', 'Brazil'],
    'PX': [-23.5, -46.6, 'br', 'Brazil'],
    'PY': [-23.5, -46.6, 'br', 'Brazil'],
    'ZZ': [-23.5, -46.6, 'br', 'Brazil'],
    'LU': [-34.6, -58.4, 'ar', 'Argentina'],
    'LO': [-34.6, -58.4, 'ar', 'Argentina'],
    'LP': [-34.6, -58.4, 'ar', 'Argentina'],
    'LQ': [-34.6, -58.4, 'ar', 'Argentina'],
    'LR': [-34.6, -58.4, 'ar', 'Argentina'],
    'LS': [-34.6, -58.4, 'ar', 'Argentina'],
    'LT': [-34.6, -58.4, 'ar', 'Argentina'],
    'LV': [-34.6, -58.4, 'ar', 'Argentina'],
    'LW': [-34.6, -58.4, 'ar', 'Argentina'],
    'AY': [-34.6, -58.4, 'ar', 'Argentina'],
    'AZ': [-34.6, -58.4, 'ar', 'Argentina'],
    'CE': [-33.4, -70.7, 'cl', 'Chile'],
    'CA': [-33.4, -70.7, 'cl', 'Chile'],
    'CB': [-33.4, -70.7, 'cl', 'Chile'],
    'CC': [-33.4, -70.7, 'cl', 'Chile'],
    'CD': [-33.4, -70.7, 'cl', 'Chile'],
    'XQ': [-33.4, -70.7, 'cl', 'Chile'],
    'CX': [-34.9, -56.2, 'uy', 'Uruguay'],
    'ZP': [-25.3, -57.6, 'py', 'Paraguay'],
    'CP': [-16.5, -68.1, 'bo', 'Bolivia'],
    'OA': [-12.0, -77.0, 'pe', 'Peru'],
    'OB': [-12.0, -77.0, 'pe', 'Peru'],
    'OC': [-12.0, -77.0, 'pe', 'Peru'],
    'HC': [-0.2, -78.5, 'ec', 'Ecuador'],
    'HK': [4.7, -74.1, 'co', 'Colombia'],
    'HJ': [4.7, -74.1, 'co', 'Colombia'],
    'YV': [10.5, -66.9, 've', 'Venezuela'],
    'YW': [10.5, -66.9, 've', 'Venezuela'],
    'YX': [10.5, -66.9, 've', 'Venezuela'],
    'YY': [10.5, -66.9, 've', 'Venezuela'],
    '8R': [6.8, -58.2, 'gy', 'Guyana'],
    'PZ': [5.8, -55.2, 'sr', 'Suriname'],
    'FY': [4.9, -52.3, 'gf', 'French Guiana']
  };
  const PREFIX_KEYS = Object.keys(PREFIX_GEO).sort((a, b) => b.length - a.length);

  function maidenheadToLatLon(grid) {
    const g = String(grid || '').trim().toUpperCase();
    if (!/^[A-R]{2}[0-9]{2}([A-X]{2})?$/.test(g)) return null;
    const lonField = g.charCodeAt(0) - 65;
    const latField = g.charCodeAt(1) - 65;
    const lonSquare = Number(g[2]);
    const latSquare = Number(g[3]);
    let lon = -180 + lonField * 20 + lonSquare * 2;
    let lat = -90 + latField * 10 + latSquare * 1;
    if (g.length === 6) {
      const lonSub = g.charCodeAt(4) - 65;
      const latSub = g.charCodeAt(5) - 65;
      lon += lonSub * (2 / 24) + (1 / 24);
      lat += latSub * (1 / 24) + (1 / 48);
    } else {
      lon += 1;
      lat += 0.5;
    }
    return { lat, lon };
  }

  function lookupGeo(cs) {
    if (!cs) return { lat: 20, lon: 0, iso: '', country: 'Global' };
    const up = String(cs).trim().toUpperCase();
    if (!isValidCallsign(up)) {
      return { lat: 20, lon: 0, iso: '', country: 'Global' };
    }
    for (const p of PREFIX_KEYS) {
      if (up.startsWith(p)) {
        const [lat, lon, iso, country] = PREFIX_GEO[p];
        return { lat, lon, iso, country };
      }
    }
    return { lat: 20, lon: 0, iso: '', country: 'Global' };
  }

  function haversine(a, b) {
    const R = 6371, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLon = (b.lon - a.lon) * rad;
    const lat1 = a.lat * rad, lat2 = b.lat * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    const km = Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(h))));
    const y = Math.sin(dLon) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    const brg = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
    return { km, brg };
  }

  function decodeTopo(topo) {
    const tf = topo.transform;
    const decodedArcs = topo.arcs.map(arc => {
      let x = 0, y = 0;
      return arc.map(pt => {
        x += pt[0]; y += pt[1];
        return [x * tf.scale[0] + tf.translate[0], y * tf.scale[1] + tf.translate[1]];
      });
    });
    const stitch = (indices) => {
      const out = [];
      for (const idx of indices) {
        const arc = idx < 0 ? decodedArcs[~idx].slice().reverse() : decodedArcs[idx];
        for (let i = (out.length ? 1 : 0); i < arc.length; i++) out.push(arc[i]);
      }
      return out;
    };
    const rings = [];
    const geoms = (topo.objects.countries || topo.objects.land).geometries || [topo.objects.land];
    for (const g of geoms) {
      if (!g) continue;
      if (g.type === 'Polygon') rings.push(stitch(g.arcs[0]));
      else if (g.type === 'MultiPolygon') {
        for (const poly of g.arcs) rings.push(stitch(poly[0]));
      }
    }
    return rings;
  }

  async function loadWorldRings(url) {
    try {
      const cached = lsGet(LS.worldMap);
      if (cached) return decodeTopo(JSON.parse(cached));
    } catch {}
    try {
      const r = await fetch(url);
      if (r.ok) {
        const topo = await r.json();
        lsSet(LS.worldMap, JSON.stringify(topo));
        return decodeTopo(topo);
      }
    } catch {}
    return [];
  }

  // =========================================================================
  // 3. RADIOID + HAMDB + OPEN-METEO + QRZ CACHES
  // =========================================================================
  const MAX_CACHE_ENTRIES = 500;
  function trimCache(obj, max) {
    const keys = Object.keys(obj);
    if (keys.length <= max) return;
    const drop = keys.length - max;
    for (let i = 0; i < drop; i++) delete obj[keys[i]];
  }

  let idCache = {};
  let idSaveTimer = null;
  try {
    const raw = lsGet(LS.idCache);
    if (raw) {
      idCache = JSON.parse(raw) || {};
      trimCache(idCache, MAX_CACHE_ENTRIES);
    }
  } catch {}

  function flushIdCache() {
    if (idSaveTimer) { clearTimeout(idSaveTimer); idSaveTimer = null; }
    lsSet(LS.idCache, JSON.stringify(idCache));
  }

  function cacheSetId(id, entry) {
    if (!id || id === '0') return;
    if (Object.prototype.hasOwnProperty.call(idCache, id)) {
      delete idCache[id];
    }
    idCache[id] = entry;
    trimCache(idCache, MAX_CACHE_ENTRIES);
    if (!idSaveTimer) {
      idSaveTimer = setTimeout(flushIdCache, 5000);
    }
  }

  // Cache-only to avoid browser CORS errors against radioid.net
  async function resolveDmrId(id, cb) {
    if (!id || id === '0') return;
    if (idCache[id]) {
      cb(idCache[id]);
    }
  }

  let geoCache = {};
  let geoSaveTimer = null;
  const geoInFlight = new Set();
  try {
    const raw = lsGet(LS.geoCache);
    if (raw) {
      geoCache = JSON.parse(raw) || {};
      trimCache(geoCache, MAX_CACHE_ENTRIES);
    }
  } catch {}

  function flushGeoCache() {
    if (geoSaveTimer) { clearTimeout(geoSaveTimer); geoSaveTimer = null; }
    lsSet(LS.geoCache, JSON.stringify(geoCache));
  }

  function cacheSetGeo(cs, entry) {
    if (Object.prototype.hasOwnProperty.call(geoCache, cs)) {
      delete geoCache[cs];
    }
    geoCache[cs] = entry;
    trimCache(geoCache, MAX_CACHE_ENTRIES);
    if (!geoSaveTimer) {
      geoSaveTimer = setTimeout(flushGeoCache, 5000);
    }
  }

  async function resolveCallsignGeo(callsign, cb) {
    const cs = String(callsign || '').trim().toUpperCase().split(/[/-]/)[0];
    if (!cs) return;
    if (geoCache[cs]) {
      if (typeof cb === 'function') cb(geoCache[cs]);
      return;
    }
    if (geoInFlight.has(cs)) return;
    geoInFlight.add(cs);

    try {
      const res = await fetch(`https://api.hamdb.org/v1/${encodeURIComponent(cs)}/json/talkmap`);
      if (res.ok) {
        const json = await res.json();
        const u = json && json.hamdb && json.hamdb.callsign;
        const lat = Number(u && u.lat);
        const lon = Number(u && u.lon);
        if (u && Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0)) {
          const city = [u.addr2, u.state, u.country].filter(Boolean).join(', ');
          const entry = { lat, lon, grid: u.grid || '', city };
          cacheSetGeo(cs, entry);
          if (typeof cb === 'function') cb(entry);
        }
      }
    } catch {} finally {
      geoInFlight.delete(cs);
    }
  }

  const wxCache = new Map();
  const wxInFlight = new Set();
  const WX_TTL_MS = 20 * 60 * 1000;

  function wmoToIconText(code, isDay) {
    if (code === 0) return [isDay ? '☀️' : '🌙', 'Clear'];
    if (code <= 2) return [isDay ? '🌤️' : '☁️', 'Partly cloudy'];
    if (code === 3) return ['☁️', 'Overcast'];
    if (code === 45 || code === 48) return ['🌫️', 'Fog'];
    if (code >= 51 && code <= 67) return ['🌧️', 'Rain'];
    if (code >= 71 && code <= 77) return ['❄️', 'Snow'];
    if (code >= 80 && code <= 82) return ['🌦️', 'Showers'];
    if (code >= 85 && code <= 86) return ['🌨️', 'Snow showers'];
    if (code >= 95) return ['⛈️', 'Storm'];
    return ['🌡️', ''];
  }

  async function resolveWeather(lat, lon, cb) {
    const key = `${lat.toFixed(1)},${lon.toFixed(1)}`;
    const hit = wxCache.get(key);
    if (hit && (Date.now() - hit.ts) < WX_TTL_MS) {
      cb(hit.data);
      return;
    }
    if (wxInFlight.has(key)) return;
    wxInFlight.add(key);
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=temperature_2m,weather_code,is_day,wind_speed_10m&timezone=auto`;
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json();
        if (json && json.current) {
          const [icon, desc] = wmoToIconText(json.current.weather_code, json.current.is_day === 1);
          const data = {
            tempC: Math.round(json.current.temperature_2m),
            windKmh: Math.round(json.current.wind_speed_10m),
            icon,
            desc,
            timezone: json.timezone || ''
          };
          wxCache.set(key, { ts: Date.now(), data });
          cb(data);
        }
      }
    } catch {} finally {
      wxInFlight.delete(key);
    }
  }

  const QRZ_PROXY_URL = (typeof location !== 'undefined' && location.hostname === 'judhi.github.io')
    ? 'https://talkmap.judhi.workers.dev'
    : '/api/qrz';
  const qrzCache = new Map();
  const qrzInFlight = new Set();

  function stripCallsign(raw) {
    // e.g. "A65IV/P" -> "A65IV", "EA8/A65IV-7" -> "A65IV"
    const parts = String(raw || '')
      .trim()
      .toUpperCase()
      .split('/')
      .map(p => p.split('-')[0].trim())
      .filter(Boolean);
    if (!parts.length) return '';
    if (parts.length === 1) return parts[0];
    return parts.reduce((longest, p) => (p.length > longest.length ? p : longest), parts[0]);
  }

  async function resolveQrzProfile(rawCall, cb) {
    const cs = stripCallsign(rawCall);
    if (cs.length < 3) return;
    if (qrzCache.has(cs)) {
      const cached = qrzCache.get(cs);
      if (cached && typeof cb === 'function') cb(cached);
      return;
    }
    if (qrzInFlight.has(cs)) return;
    qrzInFlight.add(cs);

    try {
      const res = await fetch(`${QRZ_PROXY_URL}/?call=${encodeURIComponent(cs)}`);
      if (res.status === 404) {
        qrzCache.set(cs, null);
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.call) {
        qrzCache.set(cs, null);
        return;
      }
      qrzCache.set(cs, data);
      if (typeof cb === 'function') cb(data);
    } catch {
      // leave uncached on network error so it can retry
    } finally {
      qrzInFlight.delete(cs);
    }
  }

  // =========================================================================
  // 4. STORE (PRIMARY + SECONDARY TG ROUTING)
  // =========================================================================
  function createStore(cfg) {
    const savedGrid = lsGet(LS.homeGrid, cfg.homeGrid);
    const savedCallsign = lsGet(LS.myCallsign, cfg.myCallsign || '');
    const maxPri = cfg.maxPrimaryHistory || 15;
    const maxSec = cfg.maxSecondaryHistory || 12;

    const DEFAULT_12_TGS = ['91', '424', '510', '93', '235', '262', '310', '505', '204', '228', '302', '92'];
    const dirList = Array.isArray(cfg.tgDirectory) ? cfg.tgDirectory : [];
    const dirMap = new Map(dirList.map(item => [normalizeTg(item.tg), item]));

    function normalizeChannels(source) {
      const base = Array.isArray(source) ? source : [];
      const out = [];
      const seen = new Set();
      for (let i = 0; i < base.length; i++) {
        const raw = base[i];
        const tg = normalizeTg(raw && raw.tg);
        if (!tg || seen.has(tg)) continue;
        seen.add(tg);
        const fromDir = dirMap.get(tg);
        const label = (raw && String(raw.label || '').trim()) ||
          (fromDir && String(fromDir.label || '').trim()) ||
          `TG ${tg}`;
        out.push({ id: tg, label, tg });
      }
      return out;
    }

    let savedChannels = normalizeChannels(cfg.channels);
    try {
      const rawCh = lsGet(LS.channels, '');
      if (rawCh) {
        const parsed = JSON.parse(rawCh);
        if (Array.isArray(parsed)) {
          savedChannels = normalizeChannels(parsed);
        }
      }
    } catch {}
    lsSet(LS.channels, JSON.stringify(savedChannels));

    const defaultPrimary = savedChannels.length ? normalizeTg(savedChannels[0].tg) : '';
    const savedPrimary = normalizeTg(lsGet(LS.primaryTg, defaultPrimary)) || defaultPrimary;

    let savedSecondary = [];
    try {
      const rawSec = lsGet(LS.secondaryTgs, '[]');
      savedSecondary = Array.from(new Set(JSON.parse(rawSec).map(normalizeTg).filter(Boolean)));
    } catch {}

    function loadPrimaryHistory() {
      try {
        const raw = ssGet(LS.primaryHistory, '[]');
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
          .filter(r => r && isValidCallsign(r.call))
          .slice(0, maxPri)
          .map(r => ({ ...r, isLive: false }));
      } catch {
        return [];
      }
    }

    let priSaveTimer = null;
    let pendingPriList = null;
    let secSaveTimer = null;
    let pendingSecList = null;

    function flushPrimaryHistory() {
      if (priSaveTimer) { clearTimeout(priSaveTimer); priSaveTimer = null; }
      if (!pendingPriList) return;
      const trimmed = pendingPriList
        .filter(r => r && isValidCallsign(r.call))
        .slice(0, maxPri)
        .map(r => ({ ...r, isLive: false }));
      pendingPriList = null;
      ssSet(LS.primaryHistory, JSON.stringify(trimmed));
    }

    function savePrimaryHistory(list) {
      pendingPriList = list || [];
      if (!priSaveTimer) {
        priSaveTimer = setTimeout(flushPrimaryHistory, 2000);
      }
    }

    function loadSecondaryHistory() {
      try {
        const raw = lsGet(LS.secondaryHistory, '[]');
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const cutoff = Date.now() - SEC_HIST_MAX_AGE_MS;
        return parsed
          .filter(r => r && isValidCallsign(r.call) && typeof r.ts === 'number' && r.ts >= cutoff)
          .slice(0, maxSec)
          .map(r => ({ ...r, isLive: false }));
      } catch {
        return [];
      }
    }

    function flushSecondaryHistory() {
      if (secSaveTimer) { clearTimeout(secSaveTimer); secSaveTimer = null; }
      if (!pendingSecList) return;
      const trimmed = pendingSecList
        .filter(r => r && isValidCallsign(r.call))
        .slice(0, maxSec)
        .map(r => ({ ...r, isLive: false }));
      pendingSecList = null;
      lsSet(LS.secondaryHistory, JSON.stringify(trimmed));
    }

    function saveSecondaryHistory(list) {
      pendingSecList = list || [];
      if (!secSaveTimer) {
        secSaveTimer = setTimeout(flushSecondaryHistory, 2000);
      }
    }

    const flushAllPending = () => {
      flushIdCache();
      flushGeoCache();
      flushPrimaryHistory();
      flushSecondaryHistory();
    };
    window.addEventListener('pagehide', flushAllPending);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flushAllPending();
    });

    const state = {
      appName: cfg.appName,
      myCallsign: savedCallsign,
      homeGrid: savedGrid,
      homeCoord: maidenheadToLatLon(savedGrid) || { lat: 25.075, lon: 55.145 },
      channels: savedChannels,
      tgDirectory: dirList.length ? dirList : savedChannels,
      theme: lsGet(LS.theme, cfg.defaultTheme),
      photoFrame: lsGet(LS.photoFrame, 'rounded') === 'circle' ? 'circle' : 'rounded',
      themes: cfg.themes || ['dark'],
      connState: 'connecting',
      primaryTg: savedPrimary || null,
      secondaryTgs: savedSecondary,
      isTx: false,
      active: null,
      primaryHistory: loadPrimaryHistory(),
      secondaryHistory: loadSecondaryHistory()
    };

    const listeners = new Set();
    let watchdogTimer = null;
    let emitTimer = null;

    function dispatchEmit() {
      if (emitTimer) { clearTimeout(emitTimer); emitTimer = null; }
      const snap = getSnapshot();
      listeners.forEach(fn => { try { fn(snap); } catch (e) { console.error(e); } });
    }

    function emit(immediate = false) {
      if (immediate) {
        dispatchEmit();
        return;
      }
      if (!emitTimer) {
        emitTimer = setTimeout(dispatchEmit, 120);
      }
    }

    function getSnapshot() {
      return {
        ...state,
        channels: state.channels.slice(),
        tgDirectory: state.tgDirectory.slice(),
        secondaryTgs: state.secondaryTgs.slice(),
        primaryHistory: state.primaryHistory.slice(),
        secondaryHistory: state.secondaryHistory.slice()
      };
    }

    function resetWatchdog(cs, id, tgNum) {
      clearTimeout(watchdogTimer);
      watchdogTimer = setTimeout(() => {
        if (state.active && state.active.tgNum === tgNum && (state.active.id === id || state.active.cs === cs)) {
          endPrimaryCall(cs, id, tgNum, (Date.now() - state.active.startMs) / 1000);
        }
      }, cfg.watchdogMs || 180000);
    }

    function setConnState(cs) {
      state.connState = cs;
      emit(true);
    }

    function setHomeGrid(grid) {
      const clean = String(grid || '').trim().toUpperCase();
      const coord = maidenheadToLatLon(clean);
      if (!coord) return false;
      state.homeGrid = clean;
      state.homeCoord = coord;
      lsSet(LS.homeGrid, clean);
      if (state.active) {
        const { km, brg } = haversine(state.homeCoord, state.active.coord);
        state.active.distKm = km;
        state.active.bearing = brg;
      }
      emit(true);
      return true;
    }

    function setMyCallsign(cs) {
      const clean = String(cs || '').trim().toUpperCase();
      state.myCallsign = clean;
      lsSet(LS.myCallsign, clean);
      emit(true);
      return true;
    }

    function setTheme(themeName, hostEl) {
      if (!themeName) return;
      state.theme = themeName;
      lsSet(LS.theme, themeName);
      if (hostEl) hostEl.setAttribute('data-theme', themeName);
      emit(true);
    }

    function setPhotoFrame(style) {
      const clean = style === 'circle' ? 'circle' : 'rounded';
      state.photoFrame = clean;
      lsSet(LS.photoFrame, clean);
      emit(true);
    }

    function setPrimaryTg(tg, { allowEmpty = false } = {}) {
      const clean = normalizeTg(tg);
      if (!clean && !allowEmpty) return;
      if (clean && state.primaryTg === clean) return;
      clearTimeout(watchdogTimer);
      state.primaryTg = clean || null;
      state.isTx = false;
      state.active = null;
      // Keep state.primaryHistory across TG switches
      lsSet(LS.primaryTg, state.primaryTg || '');
      emit(true);
    }

    function toggleSecondaryTg(tg) {
      const clean = normalizeTg(tg);
      if (!clean) return;
      const idx = state.secondaryTgs.indexOf(clean);
      if (idx >= 0) {
        state.secondaryTgs.splice(idx, 1);
        state.secondaryHistory = state.secondaryHistory.filter(r => r.tgNum !== clean);
      } else {
        state.secondaryTgs.push(clean);
      }
      lsSet(LS.secondaryTgs, JSON.stringify(state.secondaryTgs));
      saveSecondaryHistory(state.secondaryHistory);
      emit(true);
    }

    function setSecondaryTgs(list) {
      const clean = Array.from(new Set((list || []).map(normalizeTg).filter(Boolean)));
      state.secondaryTgs = clean;
      state.secondaryHistory = state.secondaryHistory.filter(r => clean.includes(r.tgNum));
      lsSet(LS.secondaryTgs, JSON.stringify(state.secondaryTgs));
      saveSecondaryHistory(state.secondaryHistory);
      emit(true);
    }

    function updateChannel(index, tg, label) {
      const cleanTg = normalizeTg(tg);
      if (!cleanTg || index < 0 || index >= state.channels.length) return false;
      const prev = state.channels[index];
      const oldTg = prev.tg;
      const cleanLabel = String(label || `TG ${cleanTg}`).trim();

      state.channels[index] = { id: `${index + 1}`, label: cleanLabel, tg: cleanTg };
      lsSet(LS.channels, JSON.stringify(state.channels));

      if (oldTg !== cleanTg) {
        if (state.primaryTg === oldTg) {
          clearTimeout(watchdogTimer);
          state.primaryTg = cleanTg;
          state.isTx = false;
          state.active = null;
          // Keep state.primaryHistory across TG channel updates
          lsSet(LS.primaryTg, state.primaryTg);
        }
        const sIdx = state.secondaryTgs.indexOf(oldTg);
        if (sIdx >= 0) {
          const nextSec = state.secondaryTgs.slice();
          nextSec[sIdx] = cleanTg;
          state.secondaryTgs = Array.from(new Set(nextSec));
          state.secondaryHistory = state.secondaryHistory.filter(r => r.tgNum !== oldTg);
          lsSet(LS.secondaryTgs, JSON.stringify(state.secondaryTgs));
          saveSecondaryHistory(state.secondaryHistory);
        }
      }
      emit(true);
      return true;
    }

    function addChannel(tg, label) {
      const cleanTg = normalizeTg(tg);
      if (!cleanTg) return false;
      const fromDir = dirMap.get(cleanTg);
      const cleanLabel = String(label || '').trim() ||
        (fromDir && String(fromDir.label || '').trim()) ||
        `TG ${cleanTg}`;
      const existing = state.channels.find(c => c.tg === cleanTg);
      if (existing) {
        existing.label = cleanLabel;
      } else {
        state.channels.push({ id: cleanTg, label: cleanLabel, tg: cleanTg });
      }
      lsSet(LS.channels, JSON.stringify(state.channels));
      emit(true);
      return true;
    }

    function removeChannel(tg) {
      const cleanTg = normalizeTg(tg);
      if (!cleanTg) return false;
      const next = state.channels.filter(c => c.tg !== cleanTg);
      if (next.length === state.channels.length) return false;
      state.channels = next;
      lsSet(LS.channels, JSON.stringify(state.channels));

      if (state.secondaryTgs.includes(cleanTg)) {
        state.secondaryTgs = state.secondaryTgs.filter(t => t !== cleanTg);
        state.secondaryHistory = state.secondaryHistory.filter(r => r.tgNum !== cleanTg);
        lsSet(LS.secondaryTgs, JSON.stringify(state.secondaryTgs));
        saveSecondaryHistory(state.secondaryHistory);
      }

      if (state.primaryTg === cleanTg) {
        clearTimeout(watchdogTimer);
        state.primaryTg = state.channels.length ? state.channels[0].tg : '';
        state.isTx = false;
        state.active = null;
        lsSet(LS.primaryTg, state.primaryTg);
        if (!state.primaryTg) {
          state.primaryHistory = [];
          savePrimaryHistory(state.primaryHistory);
        }
      }

      emit(true);
      return true;
    }

    function syncRowEnrichment(cs, tgNum, patch) {
      const row = state.primaryHistory.find(
        r => r.call === cs && r.tgNum === tgNum
      );
      if (row) {
        Object.assign(row, patch);
        savePrimaryHistory(state.primaryHistory);
      }
    }

    function enrichActiveLocationAndWeather(cs, tgNum) {
      const prefixGeo = lookupGeo(cs);
      const bigCountries = new Set(['us', 'ca', 'ru', 'au', 'br', 'cn', 'id']);
      const maxKm = bigCountries.has(prefixGeo.iso) ? 6500 : 2500;

      resolveCallsignGeo(cs, (exact) => {
        if (!state.active || state.active.cs !== cs || state.active.tgNum !== tgNum) return;

        // Guard against bad/stale HamDB coordinates (e.g. YU4VD returning Brazil)
        if (prefixGeo.iso) {
          const check = haversine(prefixGeo, { lat: exact.lat, lon: exact.lon });
          if (check.km > maxKm) {
            return;
          }
        }

        const { km, brg } = haversine(state.homeCoord, { lat: exact.lat, lon: exact.lon });
        state.active.coord = { lat: exact.lat, lon: exact.lon };
        state.active.hasExactGeo = true;
        if (exact.city) {
          state.active.location = exact.city;
          state.active.label = `${cs} • ${exact.city}`;
          syncRowEnrichment(cs, tgNum, { location: exact.city });
        }
        state.active.distKm = km;
        state.active.bearing = brg;
        emit();

        resolveWeather(exact.lat, exact.lon, (wx) => {
          if (!state.active || state.active.cs !== cs || state.active.tgNum !== tgNum) return;
          state.active.weather = wx;
          state.active.timezone = wx.timezone;
          syncRowEnrichment(cs, tgNum, { weather: wx, timezone: wx.timezone });
          emit();
        });
      });

      if (state.active && state.active.cs === cs && state.active.tgNum === tgNum) {
        const { lat, lon } = state.active.coord;
        resolveWeather(lat, lon, (wx) => {
          if (!state.active || state.active.cs !== cs || state.active.tgNum !== tgNum) return;
          if (!state.active.hasExactGeo && !state.active.weather) {
            state.active.weather = wx;
            state.active.timezone = wx.timezone;
            syncRowEnrichment(cs, tgNum, { weather: wx, timezone: wx.timezone });
            emit();
          }
        });
      }

      resolveQrzProfile(cs, (qrz) => {
        if (!qrz || !qrz.image) return;
        syncRowEnrichment(cs, tgNum, { image: qrz.image });
        if (!state.active || state.active.cs !== cs || state.active.tgNum !== tgNum) return;
        state.active.image = qrz.image;
        emit();
      });
    }

    function upsertPrimaryRow(info, geo, now) {
      const existingIdx = state.primaryHistory.findIndex(
        r => r.isLive && r.tgNum === info.tgNum &&
          ((info.id && r.id === info.id) || r.call === info.cs)
      );
      if (existingIdx >= 0) {
        const row = state.primaryHistory[existingIdx];
        row.master = info.master || row.master || '--';
        row.name = info.name || row.name;
        if (info.id && info.id !== '0') row.id = info.id;
        savePrimaryHistory(state.primaryHistory);
        return row;
      }

      const newRow = {
        id: info.id || '',
        call: info.cs,
        name: info.name || 'BrandMeister Operator',
        iso: geo.iso,
        tgNum: info.tgNum,
        slot: info.slot,
        master: info.master || '--',
        location: info.city || geo.country,
        weather: null,
        timezone: '',
        dur: '0s',
        ts: now,
        isLive: true
      };
      state.primaryHistory.unshift(newRow);
      if (state.primaryHistory.length > maxPri) {
        state.primaryHistory.length = maxPri;
      }
      savePrimaryHistory(state.primaryHistory);
      return newRow;
    }

    function handlePrimaryStart(info) {
      const now = Date.now();
      const geo = lookupGeo(info.cs);

      // Always record/update the row in primaryHistory (even if another station is locked in Hero)
      upsertPrimaryRow(info, geo, now);

      const isSameAsActive = state.isTx && state.active &&
        state.active.tgNum === info.tgNum &&
        ((info.id && state.active.id === info.id) || state.active.cs === info.cs);

      if (isSameAsActive) {
        resetWatchdog(state.active.cs, state.active.id, state.active.tgNum);
        emit();
        return;
      }

      // If someone else is currently talking on Hero, keep state.active locked!
      if (state.isTx && state.active && state.active.tgNum === info.tgNum) {
        emit();
        return;
      }

      const { km, brg } = haversine(state.homeCoord, geo);

      state.isTx = true;
      state.active = {
        id: info.id,
        cs: info.cs,
        name: info.name || 'BrandMeister Operator',
        location: info.city || geo.country,
        iso: geo.iso,
        coord: { lat: geo.lat, lon: geo.lon },
        hasExactGeo: false,
        tgNum: info.tgNum,
        slot: info.slot,
        master: info.master || '--',
        distKm: km,
        bearing: brg,
        label: `${info.cs} • ${info.city || geo.country}`,
        weather: null,
        timezone: '',
        image: '',
        startMs: now
      };

      resetWatchdog(info.cs, info.id, info.tgNum);
      emit();
      enrichActiveLocationAndWeather(info.cs, info.tgNum);
    }

    function endPrimaryCall(cs, id, tgNum, durSec) {
      const now = Date.now();
      const stoppedRow = state.primaryHistory.find(
        r => r.isLive && r.tgNum === tgNum &&
          ((id && r.id && id === r.id) || (cs && r.call.toUpperCase() === cs.toUpperCase()))
      );
      if (stoppedRow) {
        stoppedRow.isLive = false;
        const finalDur = durSec > 0 ? durSec : (now - stoppedRow.ts) / 1000;
        stoppedRow.dur = `${Math.max(1, Math.round(finalDur))}s`;
        stoppedRow.ts = now;
        savePrimaryHistory(state.primaryHistory);
      }

      if (!state.active) { emit(); return; }
      const sameTg = state.active.tgNum === tgNum;
      const sameCaller = (id && state.active.id && id === state.active.id) ||
                         (cs && state.active.cs && cs.toUpperCase() === state.active.cs.toUpperCase());
      if (!sameTg || !sameCaller) { emit(); return; }

      clearTimeout(watchdogTimer);

      // Auto-promote the next still-LIVE station in primaryHistory if one exists
      const nextLive = state.primaryHistory.find(r => r.isLive && r.tgNum === tgNum);
      if (nextLive) {
        const geo = lookupGeo(nextLive.call);
        const { km, brg } = haversine(state.homeCoord, geo);
        state.isTx = true;
        state.active = {
          id: nextLive.id,
          cs: nextLive.call,
          name: nextLive.name || 'BrandMeister Operator',
          location: nextLive.location || geo.country,
          iso: nextLive.iso || geo.iso,
          coord: { lat: geo.lat, lon: geo.lon },
          hasExactGeo: false,
          tgNum: nextLive.tgNum,
          slot: nextLive.slot,
          master: nextLive.master || '--',
          distKm: km,
          bearing: brg,
          label: `${nextLive.call} • ${nextLive.location || geo.country}`,
          weather: nextLive.weather || null,
          timezone: nextLive.timezone || '',
          image: '',
          startMs: nextLive.ts
        };
        resetWatchdog(nextLive.call, nextLive.id, nextLive.tgNum);
        emit();
        enrichActiveLocationAndWeather(nextLive.call, nextLive.tgNum);
      } else {
        state.isTx = false;
        emit();
      }
    }

    function handleSecondaryEvent(info, isStop) {
      if (!isValidCallsign(info.cs)) return;
      const geo = lookupGeo(info.cs);
      const now = Date.now();
      const existing = state.secondaryHistory.find(r => r.tgNum === info.tgNum && r.call === info.cs && r.isLive);

      if (isStop) {
        if (existing) {
          const started = existing.startMs || existing.ts || now;
          const durSec = Math.max(1, Math.round((now - started) / 1000));
          existing.isLive = false;
          existing.dur = `${durSec}s`;
          existing.ts = now;
          saveSecondaryHistory(state.secondaryHistory);
          emit();
        }
        return;
      }

      if (existing) return;
      state.secondaryHistory.forEach(r => {
        if (r.tgNum === info.tgNum && r.isLive) {
          const started = r.startMs || r.ts || now;
          r.isLive = false;
          r.dur = `${Math.max(1, Math.round((now - started) / 1000))}s`;
          r.ts = now;
        }
      });
      state.secondaryHistory = state.secondaryHistory.filter(r => !(r.tgNum === info.tgNum && r.call === info.cs));
      const cachedName = (info.id && idCache[info.id] && idCache[info.id].name) || '';
      const rowName = (info.name && String(info.name).trim()) || cachedName || '—';
      state.secondaryHistory.unshift({
        call: info.cs,
        name: rowName,
        id: info.id || '',
        master: info.master || '',
        iso: geo.iso,
        tgNum: info.tgNum,
        dur: '',
        startMs: now,
        ts: now,
        isLive: true
      });
      if (state.secondaryHistory.length > maxSec) {
        state.secondaryHistory.length = maxSec;
      }
      saveSecondaryHistory(state.secondaryHistory);
      emit();
    }

    function ingest(raw) {
      let payload = raw;
      if (typeof payload === 'string') {
        try { payload = JSON.parse(payload); } catch { return; }
      }
      if (payload && payload.payload) {
        if (typeof payload.payload === 'string') {
          try { payload = JSON.parse(payload.payload); } catch { payload = payload.payload; }
        } else {
          payload = payload.payload;
        }
      }
      if (!payload || typeof payload !== 'object') return;

      const tgNum = normalizeTg(payload.DestinationID ?? payload.destinationID ?? payload.tg ?? '');
      if (!tgNum) return;

      const evt = String(payload.Event || payload.event || '').toLowerCase();
      const isStop = evt.includes('stop') || evt.includes('end') || evt.includes('session-stop');
      const id = String(payload.SourceID || payload.sourceID || payload.id || '').trim();
      let cs = String(payload.SourceCall || payload.sourceCall || payload.callsign || '').trim();
      let name = String(payload.SourceName || payload.sourceName || payload.name || '').trim();
      const slot = payload.Slot || payload.slot || '1';
      const master = String(payload.LinkName || payload.master || payload.Master || '--').replace(/^Homebrew\s*/i, 'HB ');
      const dur = Number(payload.Duration || payload.duration || 0);

      if (!isValidCallsign(cs) && id && idCache[id]) {
        cs = idCache[id].callsign;
        if (!name) name = idCache[id].name;
      }

      // Global watchlist alert across ALL talkgroups (before primary/secondary filter)
      if (!isStop && isValidCallsign(cs) && window.TalkMapAlert && typeof window.TalkMapAlert.handleTransmission === 'function') {
        window.TalkMapAlert.handleTransmission({
          call: cs,
          name: name || '',
          tg: tgNum,
          ts: Date.now()
        });
      }

      const isPrimary = state.primaryTg === tgNum;
      const isSecondary = state.secondaryTgs.includes(tgNum);
      if (!isPrimary && !isSecondary) return;

      if (isStop) {
        if (isPrimary) endPrimaryCall(cs, id, tgNum, dur);
        if (isSecondary && cs) handleSecondaryEvent({ cs, tgNum }, true);
        return;
      }

      if (!isValidCallsign(cs)) {
        if (id && id !== '0') {
          resolveDmrId(id, (entry) => {
            const info = { id, cs: entry.callsign, name: entry.name, city: entry.city, tgNum, slot, master };
            if (isPrimary && state.primaryTg === tgNum) handlePrimaryStart(info);
            if (isSecondary && state.secondaryTgs.includes(tgNum)) handleSecondaryEvent(info, false);
          });
        }
        return;
      }

      if (id && id !== '0' && !idCache[id]) {
        cacheSetId(id, { callsign: cs, name: name || 'BrandMeister Operator', city: '' });
      }

      const info = { id, cs, name, city: '', tgNum, slot, master };
      if (isPrimary) handlePrimaryStart(info);
      if (isSecondary) handleSecondaryEvent(info, false);
    }

    const api = {
      getSnapshot,
      subscribe(fn) { listeners.add(fn); fn(getSnapshot()); return () => listeners.delete(fn); },
      setConnState,
      setHomeGrid,
      setMyCallsign,
      setTheme,
      setPhotoFrame,
      setPrimaryTg,
      toggleSecondaryTg,
      setSecondaryTgs,
      updateChannel,
      addChannel,
      removeChannel,
      ingest
    };
    window.__tmStoreV2 = api;
    return api;
  }

  // =========================================================================
  // 5. BRANDMEISTER HOSE CLIENT
  // =========================================================================
  function connectHose(cfg, store) {
    if (typeof window.io !== 'function') {
      store.setConnState('err');
      return null;
    }
    const socket = window.io(cfg.socketUrl, {
      path: cfg.socketPath,
      transports: ['websocket', 'polling'],
      timeout: 10000
    });
    socket.on('connect', () => {
      store.setConnState('live');
      socket.emit('join', 'everything');
    });
    socket.onAny((eventName, ...args) => {
      if (eventName === 'mqtt' || eventName === 'lh' || eventName === 'call') {
        store.ingest(args[0]);
      }
    });
    socket.on('disconnect', () => store.setConnState('offline'));
    socket.on('connect_error', () => store.setConnState('err'));
    return socket;
  }

  // Public v2 contract (isolated from live core.js)
  window.__tmServicesV2 = {
    LS,
    DEFAULT_CONFIG,
    lsGet,
    lsSet,
    ssGet,
    ssSet,
    normalizeTg,
    maidenheadToLatLon,
    latLonToMaidenhead,
    lookupGeo,
    haversine,
    decodeTopo,
    loadWorldRings,
    resolveDmrId,
    resolveCallsignGeo,
    resolveWeather,
    stripCallsign,
    resolveQrzProfile,
    createStore,
    connectHose
  };
})();
