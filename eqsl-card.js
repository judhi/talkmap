(function () {
  'use strict';

  const DEG = Math.PI / 180;
  const RAD = 180 / Math.PI;
  const LS_WORLD_MAP = 'webtion_world_110m_v1';
  const WORLD_ATLAS_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json';

  const THEMES = {
    midnight: {
      id: 'midnight',
      label: 'Midnight',
      swatch: '#0a1628',
      accent: '#38bdf8',
      bgTop: '#040914',
      bgBot: '#0b1830',
      oceanInner: '#0d2240',
      oceanOuter: '#050c19',
      land: 'rgba(25, 58, 92, 0.88)',
      stroke: 'rgba(56, 189, 248, 0.42)',
      grid: 'rgba(56, 189, 248, 0.12)',
      arc: '#38bdf8',
      arcGlow: 'rgba(56, 189, 248, 0.35)',
      hostPin: '#34d399',
      callerPin: '#38bdf8',
      labelBg: 'rgba(5, 10, 20, 0.82)',
      labelText: '#f8fafc',
      bandBg: 'rgba(9, 15, 24, 0.92)',
      bandLine: 'rgba(56, 189, 248, 0.38)',
      ink: '#f8fafc',
      inkSub: '#9fb2c7',
      inkMuted: '#94a3b8',
      ok: '#34d399',
      gold: '#f59e0b',
      goldText: '#fbbf24',
      topScrim: 'rgba(4, 9, 20, 0.82)',
      rim: 'rgba(56, 189, 248, 0.28)'
    },
    ocean: {
      id: 'ocean',
      label: 'Ocean',
      swatch: '#073147',
      accent: '#22d3ee',
      bgTop: '#031722',
      bgBot: '#073147',
      oceanInner: '#0c445e',
      oceanOuter: '#041b28',
      land: 'rgba(18, 86, 108, 0.88)',
      stroke: 'rgba(34, 211, 238, 0.46)',
      grid: 'rgba(34, 211, 238, 0.13)',
      arc: '#22d3ee',
      arcGlow: 'rgba(34, 211, 238, 0.36)',
      hostPin: '#34d399',
      callerPin: '#67e8f9',
      labelBg: 'rgba(3, 23, 34, 0.82)',
      labelText: '#ecfeff',
      bandBg: 'rgba(4, 24, 36, 0.93)',
      bandLine: 'rgba(34, 211, 238, 0.42)',
      ink: '#ecfeff',
      inkSub: '#a5d4de',
      inkMuted: '#7fb5c4',
      ok: '#34d399',
      gold: '#f59e0b',
      goldText: '#fbbf24',
      topScrim: 'rgba(3, 23, 34, 0.82)',
      rim: 'rgba(34, 211, 238, 0.30)'
    },
    emerald: {
      id: 'emerald',
      label: 'Emerald',
      swatch: '#0a2e24',
      accent: '#34d399',
      bgTop: '#03120e',
      bgBot: '#0a2e24',
      oceanInner: '#0e3d31',
      oceanOuter: '#041511',
      land: 'rgba(22, 92, 70, 0.88)',
      stroke: 'rgba(52, 211, 153, 0.44)',
      grid: 'rgba(52, 211, 153, 0.12)',
      arc: '#34d399',
      arcGlow: 'rgba(52, 211, 153, 0.34)',
      hostPin: '#fbbf24',
      callerPin: '#6ee7b7',
      labelBg: 'rgba(3, 18, 14, 0.82)',
      labelText: '#ecfdf5',
      bandBg: 'rgba(4, 20, 16, 0.93)',
      bandLine: 'rgba(52, 211, 153, 0.40)',
      ink: '#ecfdf5',
      inkSub: '#a7d9c6',
      inkMuted: '#7fb8a2',
      ok: '#34d399',
      gold: '#f59e0b',
      goldText: '#fbbf24',
      topScrim: 'rgba(3, 18, 14, 0.82)',
      rim: 'rgba(52, 211, 153, 0.28)'
    },
    teal: {
      id: 'teal',
      label: 'Teal',
      swatch: '#0d5054',
      accent: '#2dd4bf',
      bgTop: '#041f22',
      bgBot: '#0d4a4e',
      oceanInner: '#105c60',
      oceanOuter: '#05282c',
      land: 'rgba(20, 114, 114, 0.88)',
      stroke: 'rgba(45, 212, 191, 0.48)',
      grid: 'rgba(45, 212, 191, 0.13)',
      arc: '#2dd4bf',
      arcGlow: 'rgba(45, 212, 191, 0.36)',
      hostPin: '#5eead4',
      callerPin: '#99f6e4',
      labelBg: 'rgba(4, 31, 34, 0.84)',
      labelText: '#f0fdfa',
      bandBg: 'rgba(4, 24, 27, 0.30)',
      bandLine: 'rgba(45, 212, 191, 0.36)',
      ink: '#f0fdfa',
      inkSub: '#99d6d2',
      inkMuted: '#78b8b4',
      ok: '#5eead4',
      gold: '#f59e0b',
      goldText: '#fbbf24',
      topScrim: 'rgba(4, 31, 34, 0.82)',
      rim: 'rgba(45, 212, 191, 0.30)'
    },
    classic: {
      id: 'classic',
      label: 'Classic',
      swatch: '#c8b698',
      accent: '#e6cfa8',
      bgTop: '#362f26',
      bgBot: '#211c16',
      oceanInner: '#4e4538',
      oceanOuter: '#2c261f',
      land: 'rgba(196, 178, 146, 0.88)',
      stroke: 'rgba(232, 214, 184, 0.50)',
      grid: 'rgba(232, 214, 184, 0.14)',
      arc: '#f0d9b5',
      arcGlow: 'rgba(240, 217, 181, 0.30)',
      hostPin: '#d9c39b',
      callerPin: '#f2e3c6',
      labelBg: 'rgba(34, 28, 22, 0.82)',
      labelText: '#f7f1e5',
      bandBg: 'rgba(22, 18, 14, 0.30)',
      bandLine: 'rgba(232, 214, 184, 0.35)',
      ink: '#f7f1e5',
      inkSub: '#dfd2bc',
      inkMuted: '#c2b298',
      ok: '#e6cfa8',
      gold: '#d4a359',
      goldText: '#f0c987',
      topScrim: 'rgba(24, 20, 15, 0.72)',
      rim: 'rgba(232, 214, 184, 0.25)',
      photoFilter: 'saturate(0.32) sepia(0.34) contrast(0.98)'
    },
    light: {
      id: 'light',
      label: 'Light',
      swatch: '#e2e8f0',
      accent: '#0369a1',
      bgTop: '#f8fafc',
      bgBot: '#e2e8f0',
      oceanInner: '#f1f5f9',
      oceanOuter: '#dbeafe',
      land: '#cbd5e1',
      stroke: '#64748b',
      grid: 'rgba(15, 23, 42, 0.09)',
      arc: '#0369a1',
      arcGlow: 'rgba(3, 105, 161, 0.24)',
      hostPin: '#047857',
      callerPin: '#0369a1',
      labelBg: 'rgba(255, 255, 255, 0.92)',
      labelText: '#0f172a',
      bandBg: 'rgba(255, 255, 255, 0.96)',
      bandLine: '#0369a1',
      ink: '#0f172a',
      inkSub: '#475569',
      inkMuted: '#64748b',
      ok: '#047857',
      gold: '#d97706',
      goldText: '#92400e',
      topScrim: 'rgba(248, 250, 252, 0.88)',
      rim: 'rgba(3, 105, 161, 0.22)'
    }
  };

  function getTheme(id) {
    return THEMES[String(id || 'midnight').toLowerCase()] || THEMES.midnight;
  }

  function normalizeFontScale(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return 1;
    return Math.round(Math.max(0.8, Math.min(1.4, n)) * 100) / 100;
  }

  function sanitizeHexColor(v) {
    const s = String(v || '').trim();
    return /^#[0-9a-f]{6}$/i.test(s) ? s.toUpperCase() : '';
  }

  function hexToRgb(hex) {
    const h = sanitizeHexColor(hex);
    if (!h) return null;
    return {
      r: parseInt(h.slice(1, 3), 16),
      g: parseInt(h.slice(3, 5), 16),
      b: parseInt(h.slice(5, 7), 16)
    };
  }

  function hexToRgba(hex, alpha) {
    const rgb = hexToRgb(hex);
    if (!rgb) return '';
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
  }

  function isDarkHex(hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return false;
    const lum = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
    return lum < 0.35;
  }

  function isValidGrid(grid) {
    const g = String(grid || '').trim().toUpperCase();
    return /^[A-R]{2}[0-9]{2}([A-X]{2})?$/.test(g);
  }

  function gridToLatLon(grid) {
    const raw = String(grid || '').trim().toUpperCase();
    const g = raw.length >= 6 ? raw.slice(0, 6) : raw.slice(0, 4);
    if (!/^[A-R]{2}[0-9]{2}([A-X]{2})?$/.test(g)) return null;
    const lonField = g.charCodeAt(0) - 65;
    const latField = g.charCodeAt(1) - 65;
    const lonSquare = Number(g[2]);
    const latSquare = Number(g[3]);
    let lon = -180 + lonField * 20 + lonSquare * 2;
    let lat = -90 + latField * 10 + latSquare;
    if (g.length === 6) {
      lon += (g.charCodeAt(4) - 65) * (2 / 24) + 1 / 24;
      lat += (g.charCodeAt(5) - 65) * (1 / 24) + 1 / 48;
    } else {
      lon += 1;
      lat += 0.5;
    }
    return { lat: Number(lat.toFixed(4)), lon: Number(lon.toFixed(4)) };
  }

  function haversineKm(a, b) {
    if (!a || !b) return 0;
    const R = 6371;
    const dLat = (b.lat - a.lat) * DEG;
    const dLon = (b.lon - a.lon) * DEG;
    const la1 = a.lat * DEG;
    const la2 = b.lat * DEG;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
    return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(s))));
  }

  function toVec(lat, lon) {
    const la = lat * DEG;
    const lo = lon * DEG;
    return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  }

  function vecToLatLon(v) {
    const hyp = Math.hypot(v[0], v[1]);
    return {
      lat: Math.atan2(v[2], hyp) * RAD,
      lon: Math.atan2(v[1], v[0]) * RAD
    };
  }

  function midpointCoord(a, b) {
    if (a && !b) return a;
    if (!a && b) return b;
    if (!a && !b) return { lat: 20, lon: 20 };
    const va = toVec(a.lat, a.lon);
    const vb = toVec(b.lat, b.lon);
    const sum = [va[0] + vb[0], va[1] + vb[1], va[2] + vb[2]];
    const mag = Math.hypot(sum[0], sum[1], sum[2]);
    if (mag < 1e-6) return { lat: a.lat, lon: (a.lon + 90 > 180 ? a.lon - 90 : a.lon + 90) };
    return vecToLatLon([sum[0] / mag, sum[1] / mag, sum[2] / mag]);
  }

  function sampleGreatCircle(a, b, steps = 96) {
    const va = toVec(a.lat, a.lon);
    const vb = toVec(b.lat, b.lon);
    const dot = Math.max(-1, Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]));
    const omega = Math.acos(dot);
    if (omega < 1e-5) return [a, b];
    const sinO = Math.sin(omega);
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const wA = Math.sin((1 - t) * omega) / sinO;
      const wB = Math.sin(t * omega) / sinO;
      pts.push(vecToLatLon([
        wA * va[0] + wB * vb[0],
        wA * va[1] + wB * vb[1],
        wA * va[2] + wB * vb[2]
      ]));
    }
    return pts;
  }

  function decodeTopo(topo) {
    const tf = topo.transform;
    const decodedArcs = topo.arcs.map((arc) => {
      let x = 0, y = 0;
      return arc.map((pt) => {
        x += pt[0];
        y += pt[1];
        return [x * tf.scale[0] + tf.translate[0], y * tf.scale[1] + tf.translate[1]];
      });
    });
    const stitch = (indices) => {
      const out = [];
      for (const idx of indices) {
        const arc = idx < 0 ? decodedArcs[~idx].slice().reverse() : decodedArcs[idx];
        for (let i = out.length ? 1 : 0; i < arc.length; i++) out.push(arc[i]);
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

  let cachedRings = null;
  let ringsPromise = null;

  function loadWorldRings() {
    if (cachedRings && cachedRings.length) return Promise.resolve(cachedRings);
    if (ringsPromise) return ringsPromise;
    ringsPromise = (async () => {
      try {
        const lsVal = localStorage.getItem(LS_WORLD_MAP);
        if (lsVal) {
          const decoded = decodeTopo(JSON.parse(lsVal));
          if (decoded.length) {
            cachedRings = decoded;
            return decoded;
          }
        }
      } catch {}
      try {
        const res = await fetch(WORLD_ATLAS_URL);
        if (res.ok) {
          const topo = await res.json();
          try { localStorage.setItem(LS_WORLD_MAP, JSON.stringify(topo)); } catch {}
          const decoded = decodeTopo(topo);
          cachedRings = decoded;
          return decoded;
        }
      } catch {}
      ringsPromise = null;
      return [];
    })();
    return ringsPromise;
  }

  function wrapLon(lon, centerLon) {
    let d = lon - centerLon;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return d;
  }

  function drawPinLabel(ctx, x, y, text, subText, pinColor, theme, alignRight, fontScale) {
    const pinFs = Math.max(0.9, Math.min(1.25, 0.85 + normalizeFontScale(fontScale) * 0.15));
    const lblPx = Math.round(20 * pinFs);
    const subPx = Math.round(14 * pinFs);
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fillStyle = pinColor;
    ctx.globalAlpha = 0.25;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = pinColor;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.id === 'light' ? '#ffffff' : '#06101d';
    ctx.stroke();

    const lbl = String(text || '').trim().toUpperCase();
    if (lbl) {
      ctx.font = `700 ${lblPx}px "IBM Plex Mono", ui-monospace, monospace`;
      const w1 = ctx.measureText(lbl).width;
      let w2 = 0;
      if (subText) {
        ctx.font = `500 ${subPx}px "IBM Plex Mono", ui-monospace, monospace`;
        w2 = ctx.measureText(subText).width;
      }
      const boxW = Math.max(w1, w2) + 18;
      const boxH = subText ? (lblPx + subPx + 14) : (lblPx + 12);
      const bx = alignRight ? x - 14 - boxW : x + 14;
      const by = y - boxH / 2;

      ctx.fillStyle = theme.labelBg;
      ctx.strokeStyle = pinColor;
      ctx.lineWidth = 1.5;
      roundRectPath(ctx, bx, by, boxW, boxH, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = theme.labelText;
      ctx.font = `700 ${lblPx}px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.textAlign = 'left';
      ctx.fillText(lbl, bx + 9, by + lblPx + 2);
      if (subText) {
        ctx.fillStyle = theme.inkSub;
        ctx.font = `500 ${subPx}px "IBM Plex Mono", ui-monospace, monospace`;
        ctx.fillText(subText, bx + 9, by + lblPx + subPx + 6);
      }
    }
    ctx.restore();
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function orthoProject(lat, lon, cLat, cLon, radius, cx, cy) {
    const la = lat * DEG;
    const lo = lon * DEG;
    const cla = cLat * DEG;
    const clo = cLon * DEG;
    const cosc = Math.sin(cla) * Math.sin(la) + Math.cos(cla) * Math.cos(la) * Math.cos(lo - clo);
    const x = cx + radius * Math.cos(la) * Math.sin(lo - clo);
    const y = cy - radius * (Math.cos(cla) * Math.sin(la) - Math.sin(cla) * Math.cos(la) * Math.cos(lo - clo));
    return { x, y, visible: cosc >= 0, z: cosc };
  }

  function drawGlobeBackdrop(ctx, W, topH, theme, hostCoord, callerCoord, hostCall, callerCall, hostGrid, callerGrid, rings, hasNcsPhoto, hasCallerPhoto, fontScale) {
    const bg = ctx.createLinearGradient(0, 0, W, topH);
    bg.addColorStop(0, theme.bgTop);
    bg.addColorStop(1, theme.bgBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, topH);

    // Subtle background star/dot field on dark themes
    if (theme.id !== 'light') {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
      for (let i = 0; i < 42; i++) {
        const sx = ((i * 293 + 91) % W);
        const sy = ((i * 157 + 43) % topH);
        const sr = (i % 3 === 0) ? 1.5 : 0.9;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const cx = W * 0.50;
    const cy = topH * 0.52;
    const distKm = (hostCoord && callerCoord) ? haversineKm(hostCoord, callerCoord) : 0;
    const radius = Math.min(topH * 0.44, W * 0.34);

    const mid = midpointCoord(hostCoord, callerCoord);
    const cLat = Math.max(-68, Math.min(68, mid.lat));
    const cLon = mid.lon;

    // Outer atmosphere halo
    const halo = ctx.createRadialGradient(cx, cy, radius * 0.92, cx, cy, radius * 1.18);
    halo.addColorStop(0, theme.rim);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.18, 0, Math.PI * 2);
    ctx.fill();

    // Globe sphere clip
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    const sphereGrad = ctx.createRadialGradient(cx - radius * 0.28, cy - radius * 0.28, radius * 0.08, cx, cy, radius * 1.05);
    sphereGrad.addColorStop(0, theme.oceanInner);
    sphereGrad.addColorStop(1, theme.oceanOuter);
    ctx.fillStyle = sphereGrad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

    // Lat/lon graticule
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    for (let lat = -60; lat <= 60; lat += 30) {
      ctx.beginPath();
      let started = false;
      for (let lon = -180; lon <= 180; lon += 4) {
        const p = orthoProject(lat, lon, cLat, cLon, radius, cx, cy);
        if (p.visible) {
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        } else {
          started = false;
        }
      }
      ctx.stroke();
    }
    for (let lon = -180; lon < 180; lon += 30) {
      ctx.beginPath();
      let started = false;
      for (let lat = -88; lat <= 88; lat += 4) {
        const p = orthoProject(lat, lon, cLat, cLon, radius, cx, cy);
        if (p.visible) {
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        } else {
          started = false;
        }
      }
      ctx.stroke();
    }

    // Vector land polygons
    if (Array.isArray(rings) && rings.length) {
      ctx.fillStyle = theme.land;
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = 1.0;
      for (let r = 0; r < rings.length; r++) {
        const ring = rings[r];
        if (!ring || ring.length < 3) continue;
        ctx.beginPath();
        let anyVis = false;
        let started = false;
        for (let i = 0; i < ring.length; i++) {
          const p = orthoProject(ring[i][1], ring[i][0], cLat, cLon, radius, cx, cy);
          if (p.visible) {
            anyVis = true;
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
          } else {
            started = false;
          }
        }
        if (anyVis) {
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    // Dashed great-circle arc (elevated slightly above surface like TalkMap)
    if (hostCoord && callerCoord) {
      const arcPts = sampleGreatCircle(hostCoord, callerCoord, 96);
      const liftMax = Math.min(0.18, Math.max(0.05, distKm / 45000));
      const drawArcPath = () => {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < arcPts.length; i++) {
          const t = i / (arcPts.length - 1);
          const lift = 1 + Math.sin(t * Math.PI) * liftMax;
          const p = orthoProject(arcPts[i].lat, arcPts[i].lon, cLat, cLon, radius * lift, cx, cy);
          if (p.z > -0.15) {
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
          } else {
            started = false;
          }
        }
      };

      ctx.save();
      ctx.strokeStyle = theme.arcGlow;
      ctx.lineWidth = 6;
      ctx.setLineDash([]);
      drawArcPath();
      ctx.stroke();

      ctx.strokeStyle = theme.arc;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 7]);
      ctx.lineCap = 'round';
      drawArcPath();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // Globe outline rim
    ctx.strokeStyle = theme.stroke;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Draw station pins & labels outside sphere clip so labels never cut off
    const hProj = hostCoord ? orthoProject(hostCoord.lat, hostCoord.lon, cLat, cLon, radius, cx, cy) : null;
    const cProj = callerCoord ? orthoProject(callerCoord.lat, callerCoord.lon, cLat, cLon, radius, cx, cy) : null;
    if (hProj && hProj.z > -0.05) {
      drawPinLabel(ctx, hProj.x, hProj.y, hostCall, hostGrid || '', theme.hostPin, theme, Boolean(cProj && hProj.x < cProj.x), fontScale);
    }
    if (cProj && cProj.z > -0.05) {
      drawPinLabel(ctx, cProj.x, cProj.y, callerCall, callerGrid || '', theme.callerPin, theme, Boolean(hProj && cProj.x < hProj.x), fontScale);
    }

    return distKm;
  }

  function drawWorldBackdrop(ctx, W, topH, theme, hostCoord, callerCoord, hostCall, callerCall, hostGrid, callerGrid, rings, hasNcsPhoto, hasCallerPhoto, fontScale) {
    const bg = ctx.createLinearGradient(0, 0, 0, topH);
    bg.addColorStop(0, theme.bgTop);
    bg.addColorStop(1, theme.bgBot);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, topH);

    const padTop = 62;
    const padBot = 14;
    const padLeft = 24;
    const padRight = 24;
    const mapW = W - padLeft - padRight;
    const mapH = topH - padTop - padBot;

    const mid = midpointCoord(hostCoord, callerCoord);
    const centerLon = (hostCoord && callerCoord) ? mid.lon : (hostCoord ? hostCoord.lon : 0);

    const proj = (lat, lon) => {
      const dLon = wrapLon(lon, centerLon);
      return {
        x: padLeft + ((dLon + 180) / 360) * mapW,
        y: padTop + ((90 - lat) / 180) * mapH
      };
    };

    ctx.save();
    roundRectPath(ctx, padLeft, padTop, mapW, mapH, 10);
    ctx.clip();

    const sea = ctx.createLinearGradient(padLeft, padTop, padLeft, padTop + mapH);
    sea.addColorStop(0, theme.oceanOuter);
    sea.addColorStop(0.5, theme.oceanInner);
    sea.addColorStop(1, theme.oceanOuter);
    ctx.fillStyle = sea;
    ctx.fillRect(padLeft, padTop, mapW, mapH);

    // Subtle equirectangular graticule
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    for (let lat = -60; lat <= 60; lat += 30) {
      const y = padTop + ((90 - lat) / 180) * mapH;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + mapW, y);
      ctx.stroke();
    }
    for (let xOff = -150; xOff <= 150; xOff += 30) {
      const x = padLeft + ((xOff + 180) / 360) * mapW;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + mapH);
      ctx.stroke();
    }

    // Vector land polygons (with antimeridian jump protection)
    if (Array.isArray(rings) && rings.length) {
      ctx.fillStyle = theme.land;
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = 0.9;
      for (let r = 0; r < rings.length; r++) {
        const ring = rings[r];
        if (!ring || ring.length < 3) continue;
        ctx.beginPath();
        let prevX = null;
        for (let i = 0; i < ring.length; i++) {
          const p = proj(ring[i][1], ring[i][0]);
          if (i === 0 || (prevX !== null && Math.abs(p.x - prevX) > mapW * 0.45)) {
            ctx.moveTo(p.x, p.y);
          } else {
            ctx.lineTo(p.x, p.y);
          }
          prevX = p.x;
        }
        ctx.fill();
        ctx.stroke();
      }
    }

    // Dashed great-circle arc
    const distKm = (hostCoord && callerCoord) ? haversineKm(hostCoord, callerCoord) : 0;
    if (hostCoord && callerCoord) {
      const pts = sampleGreatCircle(hostCoord, callerCoord, 110);
      const drawPath = () => {
        ctx.beginPath();
        let prevX = null;
        for (let i = 0; i < pts.length; i++) {
          const p = proj(pts[i].lat, pts[i].lon);
          if (i === 0 || (prevX !== null && Math.abs(p.x - prevX) > mapW * 0.45)) {
            ctx.moveTo(p.x, p.y);
          } else {
            ctx.lineTo(p.x, p.y);
          }
          prevX = p.x;
        }
      };

      ctx.save();
      ctx.strokeStyle = theme.arcGlow;
      ctx.lineWidth = 6;
      ctx.setLineDash([]);
      drawPath();
      ctx.stroke();

      ctx.strokeStyle = theme.arc;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 7]);
      ctx.lineCap = 'round';
      drawPath();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // Subtle map frame border
    ctx.strokeStyle = theme.stroke;
    ctx.lineWidth = 1;
    roundRectPath(ctx, padLeft, padTop, mapW, mapH, 10);
    ctx.stroke();

    // Station pins & labels
    const hP = hostCoord ? proj(hostCoord.lat, hostCoord.lon) : null;
    const cP = callerCoord ? proj(callerCoord.lat, callerCoord.lon) : null;
    const pickAlignRight = (self, other) => {
      if (self.x > padLeft + mapW - 150) return true;
      if (self.x < padLeft + 150) return false;
      return Boolean(other && self.x < other.x);
    };
    if (hP) {
      drawPinLabel(ctx, hP.x, hP.y, hostCall, hostGrid || '', theme.hostPin, theme, pickAlignRight(hP, cP), fontScale);
    }
    if (cP) {
      drawPinLabel(ctx, cP.x, cP.y, callerCall, callerGrid || '', theme.callerPin, theme, pickAlignRight(cP, hP), fontScale);
    }

    return distKm;
  }

  function drawPhotoBadge(ctx, img, shape, x, y, size, theme, borderColor, caption) {
    if (!img || !img.width || !img.height || shape === 'none') return;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;

    const clipShape = () => {
      if (shape === 'circle') {
        ctx.beginPath();
        ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
        ctx.closePath();
      } else {
        roundRectPath(ctx, x, y, size, size, Math.round(size * 0.16));
      }
    };

    clipShape();
    ctx.fillStyle = theme.bandBg;
    ctx.fill();
    ctx.shadowColor = 'transparent';

    ctx.save();
    clipShape();
    ctx.clip();
    const imgRatio = img.width / img.height;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (imgRatio > 1) {
      sw = img.height;
      sx = (img.width - sw) / 2;
    } else if (imgRatio < 1) {
      sh = img.width;
      sy = (img.height - sh) * 0.25;
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, size, size);
    ctx.restore();

    clipShape();
    ctx.lineWidth = 4;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    if (caption) {
      const cap = String(caption).toUpperCase();
      ctx.font = '700 15px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      const cw = ctx.measureText(cap).width + 16;
      const cx = x + size / 2;
      const cy = y + size + 10;
      ctx.fillStyle = theme.labelBg;
      ctx.strokeStyle = theme.stroke;
      ctx.lineWidth = 1;
      roundRectPath(ctx, cx - cw / 2, cy, cw, 24, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = theme.labelText;
      ctx.fillText(cap, cx, cy + 17);
    }
    ctx.restore();
  }

  function fmtDate(d) {
    const s = String(d || '').replace(/\D/g, '');
    return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : (s || '—');
  }

  function fmtTime(t) {
    const s = String(t || '').replace(/\D/g, '');
    return s.length >= 4 ? `${s.slice(0, 2)}:${s.slice(2, 4)}Z` : (s || '—');
  }

  function extractTg(q, ev) {
    const candidates = [q && q.tg, ev && ev.tg];
    for (const c of candidates) {
      const digits = String(c ?? '').replace(/\D/g, '');
      if (digits && Number(digits) > 0) return String(Number(digits));
    }
    const comment = String((q && q.comment) || '');
    const m = comment.match(/\bTG\s*[-:#]?\s*(\d{1,7})\b/i);
    if (m && Number(m[1]) > 0) return String(Number(m[1]));
    return '';
  }

  function drawCard(canvas, opts) {
    if (!canvas || !opts) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const ev = opts.event || {};
    const q = opts.qso || {};
    const style = ['photo', 'globe', 'world'].includes(ev.cardStyle) ? ev.cardStyle : 'photo';
    const rawTheme = getTheme(ev.cardTheme);
    const theme = style === 'photo'
      ? (rawTheme.id === 'classic' ? THEMES.classic : THEMES.midnight)
      : rawTheme;
    const prize = opts.prize || null;
    const isWinner = Boolean(prize && prize.serial);
    const ncsShape = (ev.ncsPhotoShape === 'circle' || ev.ncsPhotoShape === 'rounded') ? ev.ncsPhotoShape : 'none';
    const hasNcsPhoto = Boolean(ncsShape !== 'none' && opts.ncsImg && opts.ncsImg.width > 0);
    const callerShape = (opts.callerPhotoShape === 'circle' || opts.callerPhotoShape === 'rounded')
      ? opts.callerPhotoShape
      : (ncsShape !== 'none' ? ncsShape : 'circle');
    const hasCallerPhoto = Boolean(opts.callerImg && opts.callerImg.width > 0 && opts.callerPhotoShape !== 'none');

    // Resolve font scale & custom colors (with optional opts overrides)
    const fontScale = normalizeFontScale(opts.fontScale !== undefined ? opts.fontScale : ev.cardFontScale);
    const customFontColor = sanitizeHexColor(opts.fontColor !== undefined ? opts.fontColor : ev.cardFontColor);
    const customAccentColor = sanitizeHexColor(opts.accentColor !== undefined ? opts.accentColor : ev.cardAccentColor);
    const useLightOverlay = isDarkHex(customFontColor);

    const fQsl = Math.round(36 * fontScale);
    const fTitle = Math.round(32 * fontScale);
    const fMeta = Math.round(20 * fontScale);
    const fCall = Math.round(72 * fontScale);
    const fName = Math.round(26 * fontScale);
    const fOk = Math.round(28 * fontScale);
    const fWin = Math.round(25 * fontScale);
    const fPath = Math.round(22 * fontScale);
    const fIssued = Math.round(20 * fontScale);
    const fSpecLbl = Math.round(16 * fontScale);
    const fSpecVal = Math.round(25 * fontScale);
    const fFoot = Math.round(16 * fontScale);

    const hostCall = String(ev.ownerCallsign || 'HOST').toUpperCase();
    const callerCall = String(q.call || 'CALL').toUpperCase();
    const hostGrid = String(ev.hostGrid || '').trim().toUpperCase();
    const callerGrid = String(q.gridsquare || '').trim().toUpperCase();
    const hostCoord = gridToLatLon(hostGrid);
    const callerCoord = gridToLatLon(callerGrid);
    const estDistKm = (style !== 'photo' && hostCoord && callerCoord) ? haversineKm(hostCoord, callerCoord) : 0;

    const opName = String(q.name || '').trim();
    const rightSubMaxPx = isWinner ? fWin : (estDistKm > 0 ? fPath : fIssued);

    // Compute overlay vertical metrics bottom-up so scaled fonts never clip or overlap
    const footBaseline = H - 16;
    const footGap = Math.round(14 + fFoot * 0.5);
    const specValBaseline = footBaseline - footGap - Math.round(fFoot * 0.45);
    const specLblBaseline = specValBaseline - Math.round(fSpecVal * 1.15);
    const specLineY = specLblBaseline - Math.round(fSpecLbl * 1.15) - 6;
    const opNameBaseline = specLineY - Math.round(14 + fName * 0.2);
    const callBaseline = opName
      ? (opNameBaseline - Math.round(fName * 1.08 + 6))
      : (specLineY - Math.round(18 + fCall * 0.1));
    const rightSubBaseline = specLineY - Math.round(16 + rightSubMaxPx * 0.15);
    const rightTopBaseline = rightSubBaseline - Math.round(rightSubMaxPx * 1.25 + 6);
    const overlayContentTop = Math.min(callBaseline - Math.round(fCall * 0.85), rightTopBaseline - Math.round(fOk * 0.85));

    // Globe & World Map occupy 80% of canvas height; lower QSO info overlays transparently
    const visualH = Math.round(H * 0.80);
    const overlayTop = Math.max(Math.round(H * 0.36), Math.min(Math.round(H * 0.69), overlayContentTop - 22));

    // Base fill covering bottom 20% beneath globe/map
    ctx.clearRect(0, 0, W, H);
    const baseFill = ctx.createLinearGradient(0, 0, 0, H);
    baseFill.addColorStop(0, theme.bgTop);
    baseFill.addColorStop(1, theme.bgBot);
    ctx.fillStyle = baseFill;
    ctx.fillRect(0, 0, W, H);

    let distKm = 0;
    const applyClassicFilter = Boolean(theme.photoFilter && typeof ctx.filter === 'string');

    if (style === 'globe') {
      if (applyClassicFilter) {
        const off = document.createElement('canvas');
        off.width = W;
        off.height = visualH;
        const octx = off.getContext('2d');
        distKm = drawGlobeBackdrop(octx, W, visualH, theme, hostCoord, callerCoord, hostCall, callerCall, hostGrid, callerGrid, opts.rings || [], hasNcsPhoto, hasCallerPhoto, fontScale);
        ctx.save();
        try { ctx.filter = theme.photoFilter; } catch {}
        ctx.drawImage(off, 0, 0);
        ctx.restore();
      } else {
        distKm = drawGlobeBackdrop(ctx, W, visualH, theme, hostCoord, callerCoord, hostCall, callerCall, hostGrid, callerGrid, opts.rings || [], hasNcsPhoto, hasCallerPhoto, fontScale);
      }
    } else if (style === 'world') {
      if (applyClassicFilter) {
        const off = document.createElement('canvas');
        off.width = W;
        off.height = visualH;
        const octx = off.getContext('2d');
        distKm = drawWorldBackdrop(octx, W, visualH, theme, hostCoord, callerCoord, hostCall, callerCall, hostGrid, callerGrid, opts.rings || [], hasNcsPhoto, hasCallerPhoto, fontScale);
        ctx.save();
        try { ctx.filter = theme.photoFilter; } catch {}
        ctx.drawImage(off, 0, 0);
        ctx.restore();
      } else {
        distKm = drawWorldBackdrop(ctx, W, visualH, theme, hostCoord, callerCoord, hostCall, callerCall, hostGrid, callerGrid, opts.rings || [], hasNcsPhoto, hasCallerPhoto, fontScale);
      }
    } else {
      ctx.fillStyle = theme.bgBot || '#0a121c';
      ctx.fillRect(0, 0, W, H);
      const img = opts.bgImg;
      if (img && img.width > 0 && img.height > 0) {
        const imgRatio = img.width / img.height;
        const targetRatio = W / H;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (imgRatio > targetRatio) {
          sw = img.height * targetRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / targetRatio;
          sy = (img.height - sh) / 2;
        }
        ctx.save();
        if (applyClassicFilter) {
          try { ctx.filter = theme.photoFilter; } catch {}
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
        ctx.restore();
      } else {
        const g = ctx.createLinearGradient(0, 0, W, H);
        g.addColorStop(0, theme.bgTop);
        g.addColorStop(1, theme.bgBot);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
    }

    // Soft upward-blurred backdrop under the lower overlay (no hard border)
    const fadeTop = Math.max(0, overlayTop - 76);
    if (typeof ctx.filter === 'string') {
      try {
        const blurSrc = document.createElement('canvas');
        blurSrc.width = W;
        blurSrc.height = H;
        blurSrc.getContext('2d').drawImage(canvas, 0, 0);

        const blurLayer = document.createElement('canvas');
        blurLayer.width = W;
        blurLayer.height = H - fadeTop;
        const bctx = blurLayer.getContext('2d');
        bctx.filter = 'blur(10px)';
        bctx.drawImage(blurSrc, 0, fadeTop, W, H - fadeTop, -12, -12, W + 24, H - fadeTop + 24);
        bctx.filter = 'none';
        bctx.globalCompositeOperation = 'destination-in';
        const mask = bctx.createLinearGradient(0, 0, 0, H - fadeTop);
        mask.addColorStop(0, 'rgba(0,0,0,0)');
        mask.addColorStop(0.32, 'rgba(0,0,0,0.65)');
        mask.addColorStop(1, 'rgba(0,0,0,1)');
        bctx.fillStyle = mask;
        bctx.fillRect(0, 0, W, H - fadeTop);
        ctx.drawImage(blurLayer, 0, fadeTop);
      } catch {}
    }

    // Transparent overlay band, feathered subtly upward (adapts to dark custom font colors)
    const scrim = ctx.createLinearGradient(0, fadeTop, 0, H);
    if (useLightOverlay) {
      scrim.addColorStop(0, 'rgba(248, 250, 252, 0)');
      scrim.addColorStop(0.28, 'rgba(248, 250, 252, 0.50)');
      scrim.addColorStop(0.45, 'rgba(248, 250, 252, 0.72)');
      scrim.addColorStop(1, 'rgba(248, 250, 252, 0.86)');
    } else {
      scrim.addColorStop(0, 'rgba(4, 9, 18, 0)');
      scrim.addColorStop(0.28, 'rgba(4, 9, 18, 0.24)');
      scrim.addColorStop(0.45, 'rgba(4, 9, 18, 0.36)');
      scrim.addColorStop(1, 'rgba(4, 9, 18, 0.52)');
    }
    ctx.fillStyle = scrim;
    ctx.fillRect(0, fadeTop, W, H - fadeTop);

    // Ink colors for overlay & top header
    const ovInk = customFontColor || '#f8fafc';
    const ovSub = customFontColor ? hexToRgba(customFontColor, 0.88) : '#dbe7f3';
    const ovMuted = customFontColor ? hexToRgba(customFontColor, 0.74) : '#bfd0e2';
    const ovAccent = customAccentColor || (theme.id === 'light' ? '#7dd3fc' : (theme.id === 'classic' ? '#f0d9b5' : theme.accent));
    const ovOk = customAccentColor || (theme.id === 'light' ? (useLightOverlay ? '#047857' : '#6ee7b7') : (useLightOverlay ? '#047857' : theme.ok));
    const ovGoldText = theme.id === 'light' ? (useLightOverlay ? '#92400e' : '#fde68a') : (useLightOverlay ? '#92400e' : theme.goldText);
    const hdrInk = customFontColor || theme.ink;
    const hdrSub = customFontColor ? hexToRgba(customFontColor, 0.82) : theme.inkSub;
    const hdrAccent = customAccentColor || theme.accent;

    // Top scrim & header: "QSL!" before event name (top left), evCode · de HOST (top right)
    const headerBaseline = Math.round(18 + Math.max(fQsl, fTitle) * 0.86);
    const topScrimH = Math.max(96, headerBaseline + 48);
    const topGrad = ctx.createLinearGradient(0, 0, 0, topScrimH);
    topGrad.addColorStop(0, useLightOverlay ? 'rgba(248, 250, 252, 0.88)' : theme.topScrim);
    topGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, W, topScrimH);

    const evTitle = String(ev.eventName || 'SES / Net Event');
    const evCode = String(ev.eventCode || '');
    const metaStr = `${evCode}  ·  de ${hostCall}`;

    ctx.textAlign = 'right';
    ctx.font = `500 ${fMeta}px "IBM Plex Mono", ui-monospace, monospace`;
    const metaMaxW = Math.round(W * 0.36);
    const metaMeasuredW = Math.min(metaMaxW, ctx.measureText(metaStr).width);
    ctx.fillStyle = hdrSub;
    ctx.fillText(metaStr, W - 40, headerBaseline - 2, metaMaxW);

    ctx.textAlign = 'left';
    ctx.font = `800 ${fQsl}px "Plus Jakarta Sans", -apple-system, sans-serif`;
    ctx.fillStyle = hdrAccent;
    ctx.fillText('QSL!', 40, headerBaseline);
    const qslW = ctx.measureText('QSL!').width;

    const titleX = 40 + qslW + 16;
    const titleMaxW = Math.max(120, W - 40 - metaMeasuredW - 28 - titleX);
    ctx.fillStyle = hdrInk;
    ctx.font = `700 ${fTitle}px "Plus Jakarta Sans", -apple-system, sans-serif`;
    ctx.fillText(evTitle, titleX, headerBaseline, titleMaxW);

    // NCS QRZ photo: top right, directly below NCS info
    if (hasNcsPhoto) {
      const ncsSize = 112;
      const ncsY = Math.max(62, headerBaseline + 16);
      drawPhotoBadge(ctx, opts.ncsImg, ncsShape, W - 40 - ncsSize, ncsY, ncsSize, theme, isWinner ? theme.gold : hdrAccent, '');
    }

    // Subtle outer winner frame (no hard horizontal border across overlay)
    if (isWinner) {
      ctx.strokeStyle = theme.gold;
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, W - 6, H - 6);
    }

    // Caller QRZ photo: positioned right above the caller's callsign
    if (hasCallerPhoto) {
      const callerSize = 112;
      const callerBadgeY = Math.max(headerBaseline + 20, callBaseline - Math.round(fCall * 0.80) - 18 - callerSize);
      drawPhotoBadge(ctx, opts.callerImg, callerShape, 40, callerBadgeY, callerSize, theme, isWinner ? theme.gold : ovAccent, '');
    }

    ctx.fillStyle = ovInk;
    ctx.font = `700 ${fCall}px "IBM Plex Mono", ui-monospace, monospace`;
    ctx.fillText(callerCall, 40, callBaseline, Math.round(W * 0.45));

    if (opName) {
      ctx.fillStyle = ovSub;
      ctx.font = `500 ${fName}px "Plus Jakarta Sans", -apple-system, sans-serif`;
      ctx.fillText(opName.slice(0, 34), 40, opNameBaseline, Math.round(W * 0.46));
    }

    ctx.textAlign = 'right';
    const seqLabel = q.seq ? `Seq #${String(q.seq).padStart(3, '0')}` : '';
    ctx.fillStyle = ovOk;
    ctx.font = `700 ${fOk}px "Plus Jakarta Sans", -apple-system, sans-serif`;
    ctx.fillText(seqLabel ? `QSO Confirmed  ·  ${seqLabel}` : 'QSO Confirmed', W - 40, rightTopBaseline, Math.round(W * 0.50));

    if (isWinner) {
      const totalPad = String(prize.total || 0).padStart(3, '0');
      ctx.fillStyle = ovGoldText;
      ctx.font = `700 ${fWin}px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.fillText(`Door Prize Winner  ·  Prize No. ${prize.serial} / ${totalPad}`, W - 40, rightSubBaseline, Math.round(W * 0.50));
    } else if (distKm > 0) {
      const mi = Math.round(distKm * 0.621371);
      ctx.fillStyle = ovSub;
      ctx.font = `600 ${fPath}px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.fillText(`Path: ${distKm.toLocaleString()} km (${mi.toLocaleString()} mi)`, W - 40, rightSubBaseline, Math.round(W * 0.50));
    } else {
      ctx.fillStyle = ovMuted;
      ctx.font = `500 ${fIssued}px "Plus Jakarta Sans", -apple-system, sans-serif`;
      ctx.fillText('Issued via TalkMap NCS  ·  7-day temporary eQSL', W - 40, rightSubBaseline, Math.round(W * 0.50));
    }
    ctx.textAlign = 'left';

    ctx.fillStyle = useLightOverlay ? 'rgba(15, 23, 42, 0.22)' : 'rgba(255, 255, 255, 0.24)';
    ctx.fillRect(40, specLineY, W - 80, 1);

    const modeLabel = q.submode ? `${q.mode || 'DV'}/${q.submode}` : (q.mode || '—');
    const tgVal = extractTg(q, ev);
    const cols = [
      { label: 'UTC DATE', val: fmtDate(q.qso_date) },
      { label: 'TIME', val: fmtTime(q.time_on) },
      { label: 'BAND', val: q.band || '—' },
      { label: 'MODE', val: modeLabel }
    ];
    if (tgVal) {
      cols.push({ label: 'TG', val: tgVal });
    }
    cols.push(
      { label: 'FREQ (MHz)', val: q.freq || '—' },
      { label: 'RST S/R', val: `${q.rst_sent || '59'} / ${q.rst_rcvd || '59'}` },
      { label: 'GRID', val: callerGrid || '—' }
    );

    const colW = (W - 80) / cols.length;
    for (let i = 0; i < cols.length; i++) {
      const x = 40 + i * colW;
      ctx.fillStyle = ovMuted;
      ctx.font = `600 ${fSpecLbl}px "Plus Jakarta Sans", -apple-system, sans-serif`;
      ctx.fillText(cols[i].label, x, specLblBaseline, colW - 8);
      ctx.fillStyle = ovInk;
      ctx.font = `700 ${fSpecVal}px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.fillText(String(cols[i].val), x, specValBaseline, colW - 10);
    }

    ctx.fillStyle = ovMuted;
    ctx.font = `500 ${fFoot}px "Plus Jakarta Sans", -apple-system, sans-serif`;
    const footDist = distKm > 0 ? `  ·  ${distKm.toLocaleString()} km` : '';
    const footTg = tgVal ? `  ·  TG ${tgVal}` : '';
    ctx.fillText(`To: ${callerCall}  ·  ${evTitle}${footTg}${footDist}  ·  TalkMap NCS eQSL`, 40, footBaseline, W - 80);
  }

  window.__tmEqslCard = {
    THEMES,
    getTheme,
    normalizeFontScale,
    sanitizeHexColor,
    isValidGrid,
    gridToLatLon,
    haversineKm,
    loadWorldRings,
    drawCard
  };
})();
