/* TalkMap v2 Shared Marker Overlay
 * Pill: always follows the dot (15px to the right, vertically centered).
 * Photo: 120x120 center-cropped square (shortest side scaled to 120px),
 *        anchored to the bottom-right of the dot with ample margin.
 * Border: always uses the standard neutral --tm-border (1px), never changes color on TX.
 * Exposes window.__tmOverlayV2 with attach(canvas) -> { draw, clearHit, detach }
 */
(function () {
  const photoCache = new Map();

  const photoListeners = new Set();

  function getOperatorPhoto(url) {
    if (!url) return null;
    const cleanUrl = String(url).trim().replace(/^http:\/\//i, 'https://');
    if (photoCache.has(cleanUrl)) return photoCache.get(cleanUrl);
    const img = new Image();
    img.onload = () => {
      photoListeners.forEach((fn) => {
        try { fn(); } catch {}
      });
    };
    img.onerror = () => {
      console.warn('[TalkMap] QRZ photo failed to load:', cleanUrl);
      photoCache.delete(cleanUrl);
    };
    img.src = cleanUrl;
    photoCache.set(cleanUrl, img);
    return img;
  }

  function attach(canvas, attachOpts) {
    let hitRect = null;
    let cachedBorderColor = null;
    let cachedBorderRadius = null;
    let cachedThemeKey = '';
    const onPhotoLoad = (attachOpts && typeof attachOpts.onPhotoLoad === 'function')
      ? attachOpts.onPhotoLoad
      : null;
    if (onPhotoLoad) photoListeners.add(onPhotoLoad);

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

    function getBorderStyles(palette, themeKey) {
      if (cachedBorderColor && cachedBorderRadius !== null && cachedThemeKey === themeKey) {
        return { borderColor: cachedBorderColor, borderRadius: cachedBorderRadius };
      }
      const root = (canvas.getRootNode && canvas.getRootNode()) || document;
      const rootEl = (root.getElementById && root.getElementById('tmRoot')) ||
                     (root.querySelector && root.querySelector('.tm-root'));
      const heroEl = (root.querySelector && root.querySelector('.tm-talker-card')) ||
                     (root.querySelector && root.querySelector('[data-tm="hero"]'));
      const rootStyle = rootEl ? window.getComputedStyle(rootEl) : null;
      const heroStyle = heroEl ? window.getComputedStyle(heroEl) : null;
      cachedBorderColor = (rootStyle && rootStyle.getPropertyValue('--tm-border').trim()) ||
                          palette.border ||
                          'rgba(148, 163, 184, 0.35)';
      cachedBorderRadius = (heroStyle && parseFloat(heroStyle.borderTopLeftRadius)) || 12;
      cachedThemeKey = themeKey;
      return { borderColor: cachedBorderColor, borderRadius: cachedBorderRadius };
    }

    function draw(ctx, talkP, state, palette, w, h, opts) {
      hitRect = null;
      if (!talkP || (talkP.vis === false) || !state || !state.active) return;

      const a = state.active;
      const gap = (opts && Number.isFinite(opts.gap)) ? opts.gap : 15;
      const boxH = 24;
      const screenMargin = 16;
      const photoMargin = 20;
      const size = 120;

      // 1. Draw callsign/distance pill following the dot (right side, centered)
      const distText = (typeof a.distKm === 'number' && Number.isFinite(a.distKm))
        ? `${a.distKm.toLocaleString()} km`
        : '';
      const brgText = (typeof a.bearing === 'number' && Number.isFinite(a.bearing))
        ? `${a.bearing}°`
        : '';
      const pillText = [a.cs || '', distText, brgText].filter(Boolean).join(' • ') || a.label || '';

      if (pillText) {
        ctx.font = '500 12px "Segoe UI", sans-serif';
        const pillW = ctx.measureText(pillText).width + 16;
        const pillX = Math.max(screenMargin, Math.min(w - pillW - screenMargin, talkP.x + gap));
        const pillY = Math.max(screenMargin, Math.min(h - boxH - screenMargin, talkP.y - boxH / 2));

        ctx.fillStyle = palette.pillBg || 'rgba(9, 17, 32, 0.82)';
        ctx.strokeStyle = palette.live || '#34d399';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, boxH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = palette.text || '#f1f5f9';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, pillX + pillW / 2, pillY + boxH / 2);
      }

      // 2. Draw 120x120 center-cropped QRZ photo anchored to the left of the dot
      if (a.image) {
        const img = getOperatorPhoto(a.image);
        if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
          const nw = img.naturalWidth;
          const nh = img.naturalHeight;

          const sSize = Math.min(nw, nh);
          const sx = Math.floor((nw - sSize) / 2);
          const sy = Math.floor((nh - sSize) / 2);

          const px = Math.max(screenMargin, Math.min(w - size - screenMargin, talkP.x - photoMargin - size));
          const py = Math.max(screenMargin, Math.min(h - size - screenMargin, talkP.y - size / 2));

          const { borderColor, borderRadius } = getBorderStyles(palette, `${state.theme || ''}|${palette.bg || ''}`);

          ctx.save();
          ctx.beginPath();
          ctx.roundRect(px, py, size, size, borderRadius);
          ctx.fillStyle = palette.surface || palette.pillBg || 'rgba(9, 17, 32, 0.82)';
          ctx.fill();
          ctx.clip();
          ctx.drawImage(img, sx, sy, sSize, sSize, px, py, size, size);
          ctx.restore();

          ctx.strokeStyle = borderColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(px, py, size, size, borderRadius);
          ctx.stroke();

          hitRect = { x: px, y: py, w: size, h: size, call: a.cs || '' };
        }
      }
    }

    return {
      draw,
      clearHit() { hitRect = null; },
      detach() {
        canvas.removeEventListener('mousemove', onMove);
        canvas.removeEventListener('click', onClick);
        if (onPhotoLoad) photoListeners.delete(onPhotoLoad);
      }
    };
  }

  window.__tmOverlayV2 = { getOperatorPhoto, attach };
})();
