/**
 * TalkMap Slide-Down Hover Info Bar
 * Intercepts native title="..." tooltips across both Light DOM and open Shadow DOM,
 * suppressing the small browser tooltip and displaying the text in a clean frosted bar
 * that slides down from the top center (60% width, max 3 lines).
 */
(function () {
  'use strict';

  if (window.__tmHoverInfoInit) return;
  window.__tmHoverInfoInit = true;

  const STYLE_ID = 'tmHoverInfoStyle';
  const BAR_ID = 'tmHoverInfoBar';
  const SHOW_DELAY_MS = 40;
  const HIDE_DELAY_MS = 0;

  let barEl = null;
  let textEl = null;
  let activeEl = null;
  let showTimer = null;
  let hideTimer = null;
  let lastPointerType = 'mouse';

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${BAR_ID} {
        position: fixed;
        top: 0;
        left: 50%;
        z-index: 2147483000;
        width: 60%;
        max-width: 860px;
        min-width: min(280px, 92vw);
        box-sizing: border-box;
        padding: 10px 18px;
        padding-top: max(10px, env(safe-area-inset-top));
        border-radius: 0 0 12px 12px;
        border: 1px solid rgba(56, 189, 248, 0.38);
        border-top: none;
        background: rgba(11, 17, 32, 0.90);
        color: #f1f5f9;
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
        -webkit-backdrop-filter: blur(14px) saturate(135%);
        backdrop-filter: blur(14px) saturate(135%);
        font-family: 'Plus Jakarta Sans', 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
        font-size: 13px;
        font-weight: 500;
        line-height: 1.4;
        letter-spacing: 0.01em;
        text-align: center;
        pointer-events: none;
        user-select: none;
        transform: translate3d(-50%, -105%, 0);
        opacity: 0;
        visibility: hidden;
        transition:
          transform 80ms ease-in,
          opacity 60ms ease-in,
          visibility 0ms linear 80ms;
      }
      #${BAR_ID}.is-visible {
        transform: translate3d(-50%, 0, 0);
        opacity: 1;
        visibility: visible;
        transition:
          transform 180ms cubic-bezier(0.16, 1, 0.3, 1),
          opacity 150ms ease,
          visibility 0ms linear 0ms;
      }
      #${BAR_ID}.is-light {
        background: rgba(255, 255, 255, 0.94);
        color: #0f172a;
        border-color: rgba(2, 132, 199, 0.32);
        box-shadow: 0 12px 30px rgba(15, 23, 42, 0.16);
      }
      #${BAR_ID} .tm-hi-text {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 3;
        overflow: hidden;
        text-overflow: ellipsis;
        word-break: break-word;
      }
      @media (prefers-reduced-motion: reduce) {
        #${BAR_ID},
        #${BAR_ID}.is-visible {
          transition: opacity 100ms ease, visibility 0ms linear 0ms;
        }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function ensureBar() {
    if (barEl && barEl.isConnected) return barEl;
    if (!document.body) return null;
    injectStyles();
    barEl = document.getElementById(BAR_ID);
    if (!barEl) {
      barEl = document.createElement('div');
      barEl.id = BAR_ID;
      barEl.setAttribute('role', 'tooltip');
      barEl.setAttribute('aria-hidden', 'true');
      textEl = document.createElement('div');
      textEl.className = 'tm-hi-text';
      barEl.appendChild(textEl);
      document.body.appendChild(barEl);
    } else {
      textEl = barEl.querySelector('.tm-hi-text') || barEl;
    }
    return barEl;
  }

  function isLightThemeActive() {
    const host = document.getElementById('tmHost');
    const theme = String(
      (host && host.getAttribute('data-theme')) ||
      (document.body && document.body.getAttribute('data-theme')) ||
      (document.documentElement && document.documentElement.getAttribute('data-theme')) ||
      ''
    ).toLowerCase();
    return theme === 'light' || theme === 'bright';
  }

  function isElementNode(node) {
    return node && node.nodeType === 1 && typeof node.getAttribute === 'function';
  }

  function findTipElement(evt) {
    const path = typeof evt.composedPath === 'function' ? evt.composedPath() : [];
    const list = path.length ? path : [];
    if (!list.length) {
      let cur = evt.target;
      while (cur) {
        list.push(cur);
        cur = cur.parentNode || cur.host || null;
      }
    }
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      if (!isElementNode(node)) continue;
      if (node.id === BAR_ID) return null;
      const tag = String(node.tagName || '').toUpperCase();
      if (tag === 'IFRAME' || tag === 'HTML' || tag === 'BODY') continue;
      const liveTitle = node.getAttribute('title');
      if (liveTitle && liveTitle.trim()) return node;
      const stashed = node.getAttribute('data-tm-tip');
      if (stashed && stashed.trim()) return node;
    }
    return null;
  }

  function stashTitle(el) {
    if (!isElementNode(el)) return '';
    const live = el.getAttribute('title');
    if (live !== null) {
      const trimmed = live.trim();
      if (trimmed) {
        el.setAttribute('data-tm-tip', trimmed);
        el.removeAttribute('title');
        return trimmed;
      }
      el.removeAttribute('data-tm-tip');
      return '';
    }
    return String(el.getAttribute('data-tm-tip') || '').trim();
  }

  function restoreTitle(el) {
    if (!isElementNode(el)) return;
    const stashed = el.getAttribute('data-tm-tip');
    if (stashed !== null) {
      if (!el.hasAttribute('title')) {
        el.setAttribute('title', stashed);
      }
      el.removeAttribute('data-tm-tip');
    }
  }

  function hideBar(immediate) {
    if (showTimer) { clearTimeout(showTimer); showTimer = null; }
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }

    const doHide = () => {
      if (activeEl) {
        restoreTitle(activeEl);
        activeEl = null;
      }
      if (barEl) {
        barEl.classList.remove('is-visible');
        barEl.setAttribute('aria-hidden', 'true');
      }
    };

    if (immediate || HIDE_DELAY_MS === 0) {
      doHide();
    } else {
      hideTimer = setTimeout(doHide, HIDE_DELAY_MS);
    }
  }

  function showForElement(el, immediate) {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    if (showTimer) { clearTimeout(showTimer); showTimer = null; }

    if (activeEl && activeEl !== el) {
      restoreTitle(activeEl);
    }
    activeEl = el;
    const text = stashTitle(el);
    if (!text) {
      hideBar(true);
      return;
    }

    const doShow = () => {
      if (activeEl !== el) return;
      const bar = ensureBar();
      if (!bar || !textEl) return;
      const latest = stashTitle(el) || text;
      textEl.textContent = latest;
      bar.classList.toggle('is-light', isLightThemeActive());
      bar.classList.add('is-visible');
      bar.setAttribute('aria-hidden', 'false');
    };

    if (immediate || (barEl && barEl.classList.contains('is-visible'))) {
      doShow();
    } else {
      showTimer = setTimeout(doShow, SHOW_DELAY_MS);
    }
  }

  function handleHoverEvent(e) {
    if (e.pointerType === 'touch' || (!e.pointerType && lastPointerType === 'touch')) return;
    if (e.pointerType) lastPointerType = e.pointerType;
    const el = findTipElement(e);
    if (!el) {
      if (activeEl) hideBar(true);
      return;
    }
    if (el === activeEl) {
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
      return;
    }
    showForElement(el, false);
  }

  document.addEventListener('pointerdown', (e) => {
    lastPointerType = e.pointerType || 'mouse';
    hideBar(true);
  }, true);

  document.addEventListener('pointermove', (e) => {
    if (e.pointerType) lastPointerType = e.pointerType;
    if (!activeEl) return;
    if (e.pointerType === 'touch') return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    if (path.length && path.indexOf(activeEl) !== -1) return;
    const el = findTipElement(e);
    if (!el) {
      hideBar(true);
    } else if (el !== activeEl) {
      showForElement(el, false);
    }
  }, { capture: true, passive: true });

  // Always use composedPath()-based hover resolution so Shadow DOM retargeting never cancels tooltips
  document.addEventListener('pointerover', handleHoverEvent, true);
  document.addEventListener('mouseover', handleHoverEvent, true);

  // Only hide on pointerout/mouseout when leaving the viewport entirely (relatedTarget === null)
  document.addEventListener('pointerout', (e) => {
    if (!activeEl) return;
    if (!e.relatedTarget) hideBar(true);
  }, true);

  document.addEventListener('mouseleave', () => {
    if (activeEl) hideBar(true);
  });

  document.addEventListener('focusin', (e) => {
    const el = findTipElement(e);
    if (!el) return;
    try {
      if (typeof el.matches === 'function' && !el.matches(':focus-visible')) return;
    } catch {}
    showForElement(el, true);
  }, true);

  document.addEventListener('focusout', () => {
    if (activeEl) hideBar(true);
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeEl) hideBar(true);
  }, true);

  document.addEventListener('scroll', () => {
    if (activeEl) hideBar(true);
  }, { capture: true, passive: true });

  window.addEventListener('blur', () => hideBar(true));

  // Ensure bar stylesheet/element exist once DOM is ready
  if (document.body) {
    ensureBar();
  } else {
    document.addEventListener('DOMContentLoaded', ensureBar, { once: true });
  }

  window.__tmHoverInfo = {
    hide: () => hideBar(true),
    show: (msg) => {
      const bar = ensureBar();
      if (!bar || !textEl) return;
      const t = String(msg || '').trim();
      if (!t) return hideBar(true);
      textEl.textContent = t;
      bar.classList.toggle('is-light', isLightThemeActive());
      bar.classList.add('is-visible');
      bar.setAttribute('aria-hidden', 'false');
    },
  };
})();
