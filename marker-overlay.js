/* TalkMap v2 Shared Marker Overlay
 * Landscape (w > h): photo centered above the callsign/distance pill (which sits 15px right of the dot).
 * Portrait (w <= h): photo 15px left of the dot, pill 15px right of the dot.
 * Exposes window.__tmOverlayV2 with attach(canvas) -> { draw, clearHit, detach }
 */
(function () {
  const photoCache = new Map();

  function getOperatorPhoto(url) {
    if (!url) return null;
    const cleanUrl = String(url).trim().replace(/^http:\/\//i, 'https://');
    if (photoCache.has(cleanUrl)) return photoCache.get(cleanUrl);
    const img = new Image();
    img.onerror = () => {
      console.warn('[TalkMap] QRZ photo failed to load:', cleanUrl);
      photoCache.delete(cleanUrl);
    };
    img.src = cleanUrl;
    photoCache.set(cleanUrl, img);
    return img;
  }

  function attach(canvas) {
    let hitRect = null;

    function isPointInPhoto(e) {
      if (!hitRect) return false;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      return x >= hitRect.x && x <= hitRect.x + hitRect.w &&
             y >= hitRect.y && y <= hitRect.y + hitRect.h;
    }

    function onMove(e) {
      canvas.style.cursor = isPointInPhoto(e) ? 'pointer' : 'default';
    }

    function onClick(e) {
      if (!isPointInPhoto(e) || !hitRect.call) return;
      const baseCall = String(hitRect.call).trim().toUpperCase().split('/')[0].split('-')[0];
      if (baseCall) {
        window.open(`https://www.qrz.com/db/${encodeURIComponent(baseCall)}`, '_blank', 'noopener,noreferrer');
      }
    }

    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('click', onClick);

    function draw(ctx, talkP, state, palette, w, h, opts) {
      hitRect = null;
      if (!talkP || (talkP.vis === false) || !state || !state.active) return;

      const a = state.active;
      const isLandscape = w > h;
      const gap = (opts && Number.isFinite(opts.gap)) ? opts.gap : 15;
      const boxH = 24;
      const photoGap = 10;

      // Measure the hero card directly inside the Shadow DOM
      const root = (canvas.getRootNode && canvas.getRootNode()) || document;
      const heroEl = (root.querySelector && root.querySelector('.tm-talker-card')) ||
                     (root.querySelector && root.querySelector('[data-tm="hero"]'));
      const heroRect = heroEl ? heroEl.getBoundingClientRect() : null;

      const distText = (typeof a.distKm === 'number' && Number.isFinite(a.distKm))
        ? `${a.distKm.toLocaleString()} km`
        : '';
      const brgText = (typeof a.bearing === 'number' && Number.isFinite(a.bearing))
        ? `${a.bearing}°`
        : '';
      const pillText = [a.cs || '', distText, brgText].filter(Boolean).join(' • ') || a.label || '';

      let pillX = Math.max(8, Math.min(w - 8, talkP.x + gap));
      let pillY = Math.max(8, Math.min(h - boxH - 8, talkP.y - boxH / 2));
      let pillW = 0;

      if (pillText) {
        ctx.font = '500 12px "Segoe UI", sans-serif';
        pillW = ctx.measureText(pillText).width + 16;
        pillX = Math.max(8, Math.min(w - pillW - 8, talkP.x + gap));
      }

      if (a.image) {
        const img = getOperatorPhoto(a.image);
        if (img && img.complete && img.naturalWidth > 0) {
          const maxDim = w > 860 ? 120 : 84;
          const scale = Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight, 1);
          const dw = Math.round(img.naturalWidth * scale);
          const dh = Math.round(img.naturalHeight * scale);

          let px, py;
          if (isLandscape) {
            // Landscape: top of photo matches top of hero card; centered over the pill
            const targetTop = heroRect ? heroRect.top : 72;
            py = Math.max(8, Math.min(h - dh - boxH - photoGap - 8, targetTop));
            px = pillW > 0
              ? Math.max(8, Math.min(w - dw - 8, pillX + pillW / 2 - dw / 2))
              : Math.max(8, Math.min(w - dw - 8, talkP.x + gap));
            // Keep the pill neatly tucked right below the photo
            if (pillW > 0) {
              pillY = py + dh + photoGap;
            }
          } else {
            // Portrait: top of photo is 20px below the hero card; left of the dot
            const targetTop = heroRect ? (heroRect.bottom + 20) : (talkP.y - dh / 2);
            py = Math.max(8, Math.min(h - dh - 8, targetTop));
            px = Math.max(8, Math.min(w - dw - 8, talkP.x - gap - dw));
            if (pillW > 0) {
              pillY = Math.max(8, Math.min(h - boxH - 8, py + dh / 2 - boxH / 2));
            }
          }

          ctx.save();
          ctx.beginPath();
          ctx.roundRect(px, py, dw, dh, 8);
          ctx.fillStyle = palette.pillBg || 'rgba(9, 17, 32, 0.82)';
          ctx.fill();
          ctx.clip();
          ctx.drawImage(img, px, py, dw, dh);
          ctx.restore();

          ctx.strokeStyle = palette.live || '#34d399';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(px, py, dw, dh, 8);
          ctx.stroke();

          hitRect = { x: px, y: py, w: dw, h: dh, call: a.cs || '' };
        }
      }

      if (pillText && pillW > 0) {
        ctx.fillStyle = palette.pillBg || 'rgba(9, 17, 32, 0.82)';
        ctx.strokeStyle = palette.live || '#34d399';
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, boxH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = palette.text || '#f1f5f9';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, pillX + pillW / 2, pillY + boxH / 2);
      }
    }

    return {
      draw,
      clearHit() { hitRect = null; },
      detach() {
        canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('click', onClick);
      }
    };
  }

  window.__tmOverlayV2 = { getOperatorPhoto, attach };
})();
