/* ==========================================================================
   TalkMap v2 Thin Boot / Layout Loader
   ========================================================================== */
(function () {
  'use strict';

  const svc = window.__tmServicesV2;
  if (!svc) {
    console.error('TalkMap v2: services.js not loaded');
    return;
  }

  const { LS, DEFAULT_CONFIG, lsGet, lsSet, haversine, loadWorldRings, createStore, connectHose, connectRef030 } = svc;

  const AVAILABLE_LAYOUTS = [
    'world-map-v2'
  ];

  async function mountLayout(hostEl, layoutName, api) {
    const [themeCss, layoutHtml] = await Promise.all([
      // Option 1: backticks (evaluates Date.now())
      fetch(`./themes.css?v=v37`).then(r => (r.ok ? r.text() : '')),
      fetch(`./layouts/${layoutName}.htm?v=v37`).then(r => {
        if (!r.ok) throw new Error(`Layout not found: ${layoutName}`);
        return r.text();
      })
    ]);

    if (typeof window.__talkmapCleanup === 'function') {
      window.__talkmapCleanup();
      window.__talkmapCleanup = null;
    }

    const shadow = hostEl.shadowRoot || hostEl.attachShadow({ mode: 'open' });
    const tpl = document.createElement('template');
    tpl.innerHTML = layoutHtml;

    const scripts = Array.from(tpl.content.querySelectorAll('script'));
    scripts.forEach(s => s.remove());

    shadow.innerHTML = '';
    const themeStyle = document.createElement('style');
    themeStyle.id = 'tmThemeStyle';
    themeStyle.textContent = themeCss;
    shadow.appendChild(themeStyle);
    shadow.appendChild(tpl.content.cloneNode(true));

    window.__talkmapRoot = shadow;
    window.__talkmap = api;

    for (const oldScript of scripts) {
      const s = document.createElement('script');
      s.textContent = oldScript.textContent;
      shadow.appendChild(s);
    }
  }

  async function boot() {
    let cfg = { ...DEFAULT_CONFIG };
    try {
      const res = await fetch('./config.json?v=v2');
      if (res.ok) cfg = { ...cfg, ...(await res.json()) };
    } catch {}

    const hostEl = document.getElementById('tmHost');
    if (!hostEl) return;

    const layouts = (Array.isArray(cfg.layouts) && cfg.layouts.length)
      ? cfg.layouts
      : AVAILABLE_LAYOUTS;

    const params = new URLSearchParams(window.location.search);
    const queryLayout = params.get('layout');
    const savedLayout = lsGet(LS.layout, '');
    let currentLayout = queryLayout || savedLayout || 'world-map-v2';
    if (!layouts.includes(currentLayout)) {
      layouts.unshift(currentLayout);
    }

    const store = createStore(cfg);
    const queryTheme = String(params.get('theme') || '').trim().toLowerCase();
    if (queryTheme && Array.isArray(cfg.themes) && cfg.themes.includes(queryTheme)) {
      store.setTheme(queryTheme, hostEl);
    } else {
      hostEl.setAttribute('data-theme', store.getSnapshot().theme);
    }
    hostEl.setAttribute('data-theme', store.getSnapshot().theme);

    let api = null;

    function getSnapshotWithLayout() {
      return {
        ...store.getSnapshot(),
        layout: currentLayout,
        layouts: layouts.slice()
      };
    }

    const listeners = new Set();
    let switchingLayout = false;

    function notifyAll() {
      const snap = getSnapshotWithLayout();
      listeners.forEach(fn => {
        try { fn(snap); } catch (e) { console.error(e); }
      });
    }

    store.subscribe(() => {
      if (!switchingLayout) notifyAll();
    });

    async function setLayout(nextLayout) {
      const clean = String(nextLayout || '').trim();
      if (!clean || clean === currentLayout) return false;
      switchingLayout = true;
      try {
        await mountLayout(hostEl, clean, api);
        currentLayout = clean;
        lsSet(LS.layout, clean);
        notifyAll();
        return true;
      } catch (err) {
        console.error('TalkMap v2 layout switch failed:', err);
        return false;
      } finally {
        switchingLayout = false;
      }
    }

    api = {
      getState: () => getSnapshotWithLayout(),
      onUpdate: (fn) => {
        listeners.add(fn);
        fn(getSnapshotWithLayout());
        return () => listeners.delete(fn);
      },
      setPrimaryTg: (tg, opts) => store.setPrimaryTg(tg, opts),
      toggleSecondaryTg: (tg) => store.toggleSecondaryTg(tg),
      setSecondaryTgs: (list) => {
        if (typeof store.setSecondaryTgs === 'function') store.setSecondaryTgs(list);
      },
      updateChannel: (index, tg, label) => store.updateChannel(index, tg, label),
      addChannel: (tg, label) => {
        if (typeof store.addChannel === 'function') return store.addChannel(tg, label);
        return false;
      },
      removeChannel: (tg) => {
        if (typeof store.removeChannel === 'function') return store.removeChannel(tg);
        return false;
      },
      setHomeGrid: (grid) => store.setHomeGrid(grid),
      setMyCallsign: (cs) => store.setMyCallsign(cs),
      setLayout,
      setTheme: (name) => store.setTheme(name, hostEl),
      setPhotoFrame: (style) => {
        if (typeof store.setPhotoFrame === 'function') store.setPhotoFrame(style);
      },
      pinStation: (source) => {
        if (typeof store.pinStation === 'function') return store.pinStation(source);
        return false;
      },
      unpinStation: () => {
        if (typeof store.unpinStation === 'function') store.unpinStation();
      },
      testLogbookKey: (key, remember) => store.testLogbookKey(key, remember),
      disconnectLogbook: () => store.disconnectLogbook(),
      updateLogbookConfig: (patch) => store.updateLogbookConfig(patch),
      setLogbookRemember: (flag) => store.setLogbookRemember(flag),
      getSuggestedLogMode: (tgNum) => store.getSuggestedLogMode(tgNum),
      getLogbookKeyMasked: () => store.getLogbookKeyMasked(),
      fetchLogbookPage: (opts) => store.fetchLogbookPage(opts),
      insertLogbookQso: (qso) => store.insertLogbookQso(qso),
      syncLogbook: (opts) => store.syncLogbook(opts),
      getWorkedInfo: (call) => store.getWorkedInfo(call),
      logQso: (qso) => store.logQso(qso),
      retryPendingLogs: () => store.retryPendingLogs(),
      removePendingLog: (id) => store.removePendingLog(id),
      clearSessionLogs: (inc) => store.clearSessionLogs(inc),
      getLogExportRecords: (scope) => store.getLogExportRecords(scope),
      checkQsoDupe: (call, band, mode, qsoDate) => store.checkQsoDupe(call, band, mode, qsoDate),
      loadWorldRings: () => loadWorldRings(cfg.worldAtlasUrl),
      haversine,
      getPalette: () => {
        const cs = getComputedStyle(hostEl);
        const read = (k, fb) => (cs.getPropertyValue(k) || '').trim() || fb;
        return {
          bg: read('--tm-bg', '#050a14'),
          bgGrad: read('--tm-bg-grad', '#0a1628'),
          land: read('--tm-map-land', 'rgba(20,48,76,0.72)'),
          stroke: read('--tm-map-stroke', 'rgba(56,189,248,0.24)'),
          grid: read('--tm-map-grid', 'rgba(56,189,248,0.07)'),
          arc: read('--tm-map-arc', 'rgba(56,189,248,0.85)'),
          pulse: read('--tm-map-pulse', '16, 185, 129'),
          pillBg: read('--tm-pill-bg', 'rgba(9,17,32,0.82)'),
          text: read('--tm-text', '#f1f5f9'),
          accent: read('--tm-accent', '#38bdf8'),
          live: read('--tm-live', '#34d399')
        };
      },
      openHoseline: (tg) => {
        if (!tg) return;
        const win = window.open(
          `https://hose.brandmeister.network/#/player/${encodeURIComponent(tg)}`,
          'bm_hoseline_audio',
          'width=460,height=320,resizable=yes,scrollbars=yes'
        );
        if (win) win.focus();
      }
    };

    await mountLayout(hostEl, currentLayout, api);
    lsSet(LS.layout, currentLayout);
    notifyAll();
    connectHose(cfg, store);
    if (typeof connectRef030 === 'function') connectRef030(store);
  }

  boot().catch(err => console.error('TalkMap v2 boot error:', err));
})();
