/* TalkMap v2 Shared Marker Overlay
 * Pill: always follows the dot (15px to the right, vertically centered).
 * Photo (landscape): right of the hero card, same height as hero.
 * Photo (portrait): below the hero card, left-aligned, max 40% screen width (capped to gap above list).
 * Border: always uses the standard neutral --tm-border (1px), never changes color on TX.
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
      if (!state || !state.active) return;

      const a = state.active;
      const isLandscape = w > h;
      const gap = (opts && Number.isFinite(opts.gap)) ? opts.gap : 15;
      const boxH = 24;
      const margin = 16;

      // Measure hero card and bottom list directly inside the Shadow DOM
      const root = (canvas.getRootNode && canvas.getRootNode()) || document;
      const rootEl = (root.getElementById && root.getElementById('tmRoot')) ||
                     (root.querySelector && root.querySelector('.tm-root'));
      const heroEl = (root.querySelector && root.querySelector('.tm-talker-card')) ||
                     (root.querySelector && root.querySelector('[data-tm="hero"]'));
      const bottomEl = (root.getElementById && root.getElementById('tmBottom')) ||
                       (root.querySelector && root.querySelector('.tm-bottom'));

      const heroRect = heroEl ? heroEl.getBoundingClientRect() : null;
      const bottomRect = bottomEl ? bottomEl.getBoundingClientRect() : null;
      const heroStyle = heroEl ? window.getComputedStyle(heroEl) : null;
      const rootStyle = rootEl ? window.getComputedStyle(rootEl) : null;

      // 1. Draw callsign/distance pill following the dot (right side, centered)
      if (talkP && talkP.vis !== false) {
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
          const pillX = Math.max(margin, Math.min(w - pillW - margin, talkP.x + gap));
          const pillY = Math.max(margin, Math.min(h - boxH - margin, talkP.y - boxH / 2));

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
      }

      // 2. Draw QRZ photo anchored to the hero card (static idle border color on TX)
      if (a.image && heroRect && heroRect.width > 0 && heroRect.height > 0) {
        const img = getOperatorPhoto(a.image);
        if (img && img.complete && img.naturalWidth > 0) {
          const borderColor = (rootStyle && rootStyle.getPropertyValue('--tm-border').trim()) ||
                              palette.border ||
                              'rgba(148, 163, 184, 0.35)';
          const borderWidth = 1;
          const borderRadius = (heroStyle && parseFloat(heroStyle.borderTopLeftRadius)) || 14;

          let px, py, dw, dh;
          const aspect = img.naturalWidth / img.naturalHeight;

          if (isLandscape) {
            // Landscape: right of hero card, exact same height & top edge
            dh = Math.round(heroRect.height);
            dw = Math.round(dh * aspect);

            const maxW = Math.max(40, w - (heroRect.right + margin) - margin);
            if (dw > maxW) {
              dw = Math.round(maxW);
              dh = Math.round(dw / aspect);
            }

            px = heroRect.right + margin;
            py = heroRect.top + (heroRect.height - dh) / 2;
          } else {
            // Portrait: below hero card, left-aligned, max 40% of screen width
            const topEdge = heroRect.bottom + 12;
            const listTop = bottomRect ? bottomRect.top : h;
            const availH = Math.max(0, listTop - topEdge - 12);
            const maxW = Math.round(w * 0.40);

            if (availH < 30 || maxW < 30) return;

            dw = maxW;
            dh = Math.round(dw / aspect);
            if (dh > availH) {
              dh = Math.round(availH);
              dw = Math.round(dh * aspect);
            }

            px = heroRect.left; // aligns neatly with left edge of hero card
            py = topEdge;
          }

          ctx.save();
          ctx.beginPath();
          ctx.roundRect(px, py, dw, dh, borderRadius);
          ctx.fillStyle = palette.surface || palette.pillBg || 'rgba(9, 17, 32, 0.82)';
          ctx.fill();
          ctx.clip();
          ctx.drawImage(img, px, py, dw, dh);
          ctx.restore();

          ctx.strokeStyle = borderColor;
          ctx.lineWidth = borderWidth;
          ctx.beginPath();
          ctx.roundRect(px, py, dw, dh, borderRadius);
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
