/* TalkMap v2 Shared Marker Overlay (QRZ photo left of dot + pill right of dot)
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
      const gap = (opts && Number.isFinite(opts.gap)) ? opts.gap : 15;
      const boxH = 24;

      const distText = (typeof a.distKm === 'number' && Number.isFinite(a.distKm))
        ? `${a.distKm.toLocaleString()} km`
        : '';
      const brgText = (typeof a.bearing === 'number' && Number.isFinite(a.bearing))
        ? `${a.bearing}°`
        : '';
      const pillText = [a.cs || '', distText, brgText].filter(Boolean).join(' • ') || a.label || '';

      if (pillText) {
        ctx.font = '500 12px "Segoe UI", sans-serif';
        const lw = ctx.measureText(pillText).width + 16;

        const pillX = Math.max(8, Math.min(w - lw - 8, talkP.x + gap));
        const pillY = Math.max(8, Math.min(h - boxH - 8, talkP.y - boxH / 2));

        ctx.fillStyle = palette.pillBg || 'rgba(9, 17, 32, 0.82)';
        ctx.strokeStyle = palette.live || '#34d399';
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, lw, boxH, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = palette.text || '#f1f5f9';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, pillX + lw / 2, pillY + boxH / 2);
      }

      if (a.image) {
        const img = getOperatorPhoto(a.image);
        if (img && img.complete && img.naturalWidth > 0) {
          const maxDim = w > 860 ? 120 : 84;
          const scale = Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight, 1);
          const dw = Math.round(img.naturalWidth * scale);
          const dh = Math.round(img.naturalHeight * scale);

          const px = Math.max(8, Math.min(w - dw - 8, talkP.x - gap - dw));
          const py = Math.max(8, Math.min(h - dh - 8, talkP.y - dh / 2));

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
