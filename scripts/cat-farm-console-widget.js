/* CAT_FARM_NATIVE_WIDGET_V8_TIP */
async function openLocalLoopbackInBrowser(targetUrl, onFeedback) {
  const cleanUrl = String(targetUrl || '').trim();
  if (!cleanUrl) return { ok: false, error: '未获取到本地 Web UI 地址' };
  let openedByBridge = false;
  try {
    const br = await api('/api/open-browser', 'POST', { url: cleanUrl });
    if (br?.ok && (!br.url || br.url === cleanUrl)) {
      openedByBridge = true;
    }
  } catch {}
  if (openedByBridge) {
    const okMsg = '🌐 已在系统默认浏览器打开独立 Web UI 窗口';
    if (typeof onFeedback === 'function') onFeedback(okMsg, false);
    else if (typeof showConsoleToast === 'function') showConsoleToast(okMsg);
    return { ok: true, url: cleanUrl };
  }
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(cleanUrl);
      copied = true;
    }
  } catch {}
  try { window.open?.(cleanUrl, '_blank', 'noopener,noreferrer'); } catch {}
  const msg = `🌐 已尝试唤起浏览器${copied ? '并复制地址' : ''}：${cleanUrl}`;
  if (typeof onFeedback === 'function') onFeedback(msg, false);
  else if (typeof showConsoleToast === 'function') showConsoleToast(msg);
  return { ok: true, url: cleanUrl, fallback: true };
}

(function registerCatFarmNativeWidget() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const STYLE_ID = 'cfNativeWidgetStyle';
  function ensureStyles() {
    const cssText = `
      .cf-game-viewport { position: relative; width: 100%; height: 740px; min-height: 700px; border-radius: 22px; overflow: hidden; border: 1.5px solid rgba(255,255,255,0.22); box-shadow: 0 20px 44px rgba(0,0,0,0.38); background: linear-gradient(180deg, #bae6fd 0%, #dcfce7 55%, #fef3c7 100%); user-select: none; color: #f8fafc; }
      .cf-game-viewport.is-night { background: linear-gradient(180deg, #0b1120 0%, #1e1b4b 55%, #064e3b 100%); }
      .cf-zen-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; z-index: 0; }
      .cf-zen-bg-scrim { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(15,23,42,0.24) 0%, rgba(15,23,42,0.05) 30%, rgba(15,23,42,0.22) 100%); pointer-events: none; z-index: 1; }
      @keyframes cfBob { 0%,100% { transform: translateY(0px); } 50% { transform: translateY(-4px); } }
      @keyframes cfSway { 0%,100% { transform: translateX(-50%) rotate(-1.5deg); } 50% { transform: translateX(-50%) rotate(1.5deg); } }
      .cf-harvest-pop { animation: cfBob 1.7s ease-in-out infinite; }
      .cf-sway { transform-origin: bottom center; animation: cfSway 3.4s ease-in-out infinite; }
      .cf-hud-glass { background: rgba(15, 23, 42, 0.74); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid rgba(255,255,255,0.18); border-radius: 14px; color: #f8fafc; box-shadow: 0 8px 24px rgba(0,0,0,0.28); }
      .cf-hud-topbar { position: absolute; top: 10px; left: 12px; right: 12px; padding: 6px 12px; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; z-index: 6; }
      .cf-hud-topbar-left { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
      .cf-hud-topbar-right { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: flex-end; margin-left: auto; }
      .cf-hud-toast { position: absolute; top: 56px; left: 50%; transform: translateX(-50%); height: 30px; max-width: calc(100% - 40px); padding: 0 14px; border-radius: 999px; display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; z-index: 12; backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); box-shadow: 0 6px 18px rgba(0,0,0,0.34); white-space: nowrap; overflow: hidden; transition: opacity .25s ease, visibility .25s ease; }
      .cf-hud-toast.is-hidden { opacity: 0; visibility: hidden; pointer-events: none; }
      .cf-hud-toast.is-ok { background: rgba(6, 78, 59, 0.92); border: 1px solid rgba(52, 211, 153, 0.65); color: #ecfdf5; }
      .cf-hud-toast.is-err { background: rgba(127, 29, 29, 0.92); border: 1px solid rgba(248, 113, 113, 0.65); color: #fef2f2; }
      .cf-msg-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 540px; }
      .cf-zen-main { position: absolute; top: 60px; left: 12px; right: 12px; bottom: 12px; display: flex; gap: 12px; align-items: stretch; z-index: 4; }
      .cf-zen-stage { flex: 0 0 auto; width: clamp(460px, 54%, 590px); min-width: 0; display: flex; flex-direction: column; padding: 10px; border-radius: 18px; background: rgba(15, 23, 42, 0.28); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); border: 1.5px solid rgba(255,255,255,0.24); box-shadow: inset 0 1px 0 rgba(255,255,255,0.16); }
      .cf-zen-grid { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); grid-template-rows: repeat(4, minmax(0, 1fr)); gap: 8px; }
      .cf-zen-cell { position: relative; border-radius: 12px; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; padding: 4px; overflow: hidden; transition: filter .14s ease, border-color .14s ease, box-shadow .14s ease; }
      .cf-zen-cell:hover { filter: brightness(1.09); box-shadow: 0 4px 12px rgba(251, 191, 36, 0.34); }
      .cf-zen-cell.is-sel { box-shadow: 0 0 0 2.5px #38bdf8, 0 6px 14px rgba(56, 189, 248, 0.45); }
      .cf-zen-cell.is-target { box-shadow: 0 0 0 2.5px #22c55e; }
      .cf-zen-cell.is-unlocked { background-size: cover; background-position: center; border: 1.5px solid rgba(180, 83, 9, 0.8); border-bottom: 4px solid #78350f; }
      .cf-zen-cell.is-locked { background: #334155; border: 1px solid rgba(226,232,240,0.28); justify-content: center; gap: 4px; }
      .cf-zen-cell.is-unlockable { background: #14532d; border: 1.5px dashed #fbbf24; justify-content: center; gap: 4px; }
      .cf-cell-grass-bg { position: absolute; inset: 0; background-size: cover; background-position: center; pointer-events: none; z-index: 0; }
      .cf-cell-grass-bg.is-gray { filter: grayscale(0.95) brightness(0.62) contrast(0.92); }
      .cf-cell-lock-pill { position: relative; z-index: 2; font-size: calc(var(--cf-crop-font, 13px) * 0.88); font-weight: 800; padding: 2px 7px; border-radius: 999px; }
      .cf-cell-top { position: absolute; top: 3px; left: 4px; right: 4px; display: flex; justify-content: space-between; align-items: center; gap: 2px; pointer-events: none; z-index: 3; }
      .cf-cell-coord { font-size: calc(var(--cf-crop-font, 13px) * 0.78); font-weight: 800; padding: 1px 4px; border-radius: 5px; background: rgba(15, 23, 42, 0.72); color: #f8fafc; line-height: 1.25; }
      .cf-cell-star { font-size: calc(var(--cf-crop-font, 13px) * 0.74); font-weight: 800; padding: 1px 3px; border-radius: 5px; background: rgba(255, 255, 255, 0.92); line-height: 1.25; }
      .cf-cell-badge { position: absolute; top: 21px; left: 50%; transform: translateX(-50%); font-size: calc(var(--cf-crop-font, 13px) * 0.8); font-weight: 800; padding: 1px 6px; border-radius: 999px; white-space: nowrap; z-index: 4; pointer-events: none; box-shadow: 0 2px 6px rgba(0,0,0,0.28); }
      .cf-cell-badge.ready { background: #fef08a; color: #c2410c; border: 1px solid #ea580c; }
      .cf-cell-badge.dry { background: #e0f2fe; color: #0369a1; border: 1px solid #0284c7; }
      .cf-cell-badge.wilted { background: #fee2e2; color: #b91c1c; border: 1px solid #ef4444; }
      .cf-cell-extras { position: absolute; bottom: 22px; left: 4px; right: 4px; display: flex; justify-content: space-between; pointer-events: none; z-index: 3; }
      .cf-cell-mini { width: 15px; height: 15px; border-radius: 999px; font-size: 8.5px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; color: #fff; border: 1px solid #fff; }
      .cf-cell-mini.irr { background: #0ea5e9; }
      .cf-cell-mini.leaf { background: #b45309; }
      .cf-cell-stage { position: relative; flex: 1; width: 100%; min-height: 0; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 1px; pointer-events: none; z-index: 2; }
      .cf-cell-pot { width: 42px; height: 34px; object-fit: contain; z-index: 1; filter: drop-shadow(0 2px 3px rgba(0,0,0,0.35)); }
      .cf-cell-crop { position: absolute; bottom: 18px; left: 50%; transform: translateX(-50%); object-fit: contain; z-index: 2; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.32)); }
      .cf-cell-crop.is-wilted { opacity: 0.62; filter: saturate(0.42); }
      .cf-cell-name { width: calc(100% - 4px); text-align: center; font-size: var(--cf-crop-font, 13px); font-weight: 800; padding: 2px 5px; border-radius: 6px; background: rgba(255,255,255,0.92); color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; z-index: 3; }
      .cf-font-ctrl { display: inline-flex; align-items: center; gap: 3px; padding: 2px 6px; border-radius: 999px; background: rgba(255,255,255,0.12); font-size: 11px; font-weight: 700; }
      .cf-hud-glass .cf-font-ctrl button { padding: 1px 6px; font-size: 11px; border-radius: 6px; line-height: 1.3; min-width: 0; }
      .cf-zen-right-dock { flex: 1; min-width: 310px; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
      .cf-dock-card { position: relative; z-index: 2; padding: 9px 11px; display: flex; flex-direction: column; gap: 7px; }
      .cf-dock-card.cf-dock-top { z-index: 12; overflow: visible; }
      .cf-tile-embedded { z-index: 1; flex: 1; min-height: 0; overflow: hidden; }
      .cf-kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
      .cf-kpi-box { border: 1px solid rgba(255,255,255,0.14); border-radius: 10px; padding: 5px 7px; background: rgba(255,255,255,0.06); display: flex; flex-direction: column; gap: 1px; cursor: default; }
      .cf-kpi-box.is-btn { cursor: pointer; transition: border-color .14s ease, background .14s ease; }
      .cf-kpi-box.is-btn:hover { border-color: rgba(251,191,36,0.72); background: rgba(255,255,255,0.11); }
      .cf-kpi-lbl { font-size: 10px; color: rgba(203,213,225,0.88); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .cf-kpi-val { font-size: 13px; font-weight: 800; color: #f8fafc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .cf-flat-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 5px; }
      .cf-flat-btn { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 6px 4px; border-radius: 10px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.16); color: #f8fafc; cursor: pointer; font-size: 11px; font-weight: 700; transition: border-color .14s ease, background .14s ease; min-width: 0; }
      .cf-flat-btn:hover { border-color: rgba(251,191,36,0.8); background: rgba(255,255,255,0.12); }
      .cf-flat-btn.is-open { border-color: #fbbf24; background: rgba(245,158,11,0.22); }
      .cf-flat-btn img { width: 24px; height: 24px; object-fit: contain; pointer-events: none; }
      .cf-flat-btn span.cf-flat-ico { font-size: 20px; line-height: 24px; }
      .cf-flat-lbl { font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
      .cf-tip-wrap { position: relative; display: inline-flex; align-items: center; }
      .cf-tip-bubble { position: absolute; right: 0; top: calc(100% + 6px); width: 256px; padding: 8px 10px; border-radius: 10px; background: rgba(15, 23, 42, 0.96); border: 1px solid rgba(52, 211, 153, 0.52); color: #e2e8f0; font-size: 11px; line-height: 1.48; box-shadow: 0 12px 28px rgba(0,0,0,0.45); opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .15s ease; z-index: 30; white-space: normal; }
      .cf-tip-wrap:hover .cf-tip-bubble, .cf-tip-wrap:focus-within .cf-tip-bubble { opacity: 1; visibility: visible; }
      .cf-hud-glass .small, .cf-hud-glass a.small { padding: 4px 10px; font-size: 12px; border-radius: 10px; }
      .cf-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; background: rgba(255,255,255,0.14); color: #f8fafc; }
      .cf-pill.y { background: rgba(245, 158, 11, 0.28); color: #fde68a; }
      .cf-pill.g { background: rgba(34, 197, 94, 0.28); color: #bbf7d0; }
      .cf-pill.b { background: rgba(56, 189, 248, 0.28); color: #bae6fd; }
      .cf-prog { width: 76px; height: 6px; border-radius: 999px; background: rgba(255,255,255,0.22); overflow: hidden; display: inline-block; vertical-align: middle; }
      .cf-prog > span { display: block; height: 100%; background: linear-gradient(90deg, #34d399, #fbbf24); }
      .cf-modal-backdrop { position: absolute; inset: 0; background: rgba(2, 6, 23, 0.48); backdrop-filter: blur(4px); z-index: 16; display: flex; align-items: stretch; justify-content: center; padding: 62px 22px 18px 22px; }
      .cf-modal-sheet { width: 100%; max-width: 820px; height: 100%; max-height: 100%; display: flex; flex-direction: column; padding: 14px 16px; gap: 10px; overflow: hidden; }
      .cf-drawer-scroll { overflow-y: auto; flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: flex-start; align-items: stretch; gap: 8px; padding-right: 4px; }
      .cf-patrol-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; align-items: end; }
      .cf-field { display: flex; flex-direction: column; gap: 5px; font-size: 11.5px; color: #cbd5e1; min-width: 0; }
      .cf-field .cf-inline-input { width: 100%; height: 34px; box-sizing: border-box; }
      .cf-patrol-actions-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-top: 2px; }
      .cf-check-group { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
      .cf-check-item { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #cbd5e1; cursor: pointer; margin: 0; line-height: 1.2; }
      .cf-check-item input[type="checkbox"] { margin: 0; flex-shrink: 0; }
      .cf-box { border: 1px solid rgba(148,163,184,0.22); border-radius: 12px; padding: 9px 11px; background: rgba(255,255,255,0.05); display: flex; flex-direction: column; gap: 7px; }
      .cf-catalog { display: grid; grid-template-columns: repeat(auto-fill, minmax(146px, 1fr)); gap: 7px; }
      .cf-item { border: 1px solid rgba(148,163,184,0.22); border-radius: 10px; padding: 7px 8px; background: rgba(255,255,255,0.05); display: flex; flex-direction: column; gap: 4px; justify-content: space-between; }
      .cf-item.is-lock { opacity: 0.52; }
      .cf-subtabs { display: flex; gap: 6px; padding: 4px; border-radius: 11px; background: rgba(15,23,42,0.52); border: 1px solid rgba(255,255,255,0.14); }
      .cf-subtab-btn { flex: 1; padding: 6px 12px; border-radius: 8px; border: none; background: transparent; color: #cbd5e1; font-size: 12.5px; font-weight: 800; cursor: pointer; }
      .cf-subtab-btn.is-active { background: linear-gradient(135deg, #f59e0b, #ea580c); color: #fff; }
      .cf-poster { max-width: 420px; width: 100%; border-radius: 12px; border: 1px solid rgba(148,163,184,0.3); }
      .cf-inline-input { font-family: inherit; font-size: 12.5px; padding: 4px 8px; border-radius: 8px; border: 1px solid rgba(148,163,184,0.5); background: rgba(15, 23, 42, 0.78); color: #f8fafc; outline: none; }
      @media (max-width: 960px) {
        .cf-game-viewport { height: auto; min-height: 760px; }
        .cf-zen-main { position: relative; top: auto; left: auto; right: auto; bottom: auto; margin: 68px 10px 12px 10px; flex-direction: column; }
        .cf-zen-stage { width: 100%; min-height: 400px; }
        .cf-zen-right-dock { width: 100%; min-width: 0; }
      }
    `;
    const existing = document.getElementById(STYLE_ID);
    if (existing) {
      if (existing.textContent !== cssText) existing.textContent = cssText;
      return;
    }
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = cssText;
    document.head.appendChild(st);
  }

  function fmtCoord(x, y) {
    return `${y}行${x}列`;
  }

  function fmtKey(key) {
    const m = /^(\d+),(\d+)$/.exec(String(key || '').trim());
    return m ? `${m[2]}行${m[1]}列` : String(key || '');
  }

  function renderFallbackCropSvg(plant, crop, size = 46) {
    const pal = crop?.palette || { main: '#22c55e', accent: '#15803d', bloom: '#fb7185' };
    if (!plant.germinated) {
      return `<svg width="${size}" height="${size}" viewBox="0 0 60 60"><ellipse cx="25" cy="40" rx="6" ry="4" fill="#fbbf24"/><ellipse cx="35" cy="42" rx="5" ry="3.5" fill="#d97706"/></svg>`;
    }
    if ((plant.stage || 0) === 0) {
      return `<svg width="${size}" height="${size}" viewBox="0 0 60 60"><path d="M30 50 Q30 30 28 22" stroke="${pal.accent}" stroke-width="4" fill="none"/><ellipse cx="20" cy="24" rx="9" ry="5" transform="rotate(-24 20 24)" fill="${pal.main}"/><ellipse cx="39" cy="26" rx="8" ry="4.5" transform="rotate(20 39 26)" fill="${pal.main}"/></svg>`;
    }
    return `<svg width="${size}" height="${size}" viewBox="0 0 60 60"><circle cx="30" cy="34" r="14" fill="${pal.main}" stroke="${pal.accent}" stroke-width="2"/><circle cx="24" cy="24" r="6" fill="${pal.bloom}"/><circle cx="36" cy="26" r="6" fill="${pal.bloom}"/></svg>`;
  }

  window.__mountCatFarmNativeWidget = async function mountCatFarmNativeWidget(hostEl) {
    if (!hostEl || hostEl.dataset.cfMounted === '1') return;
    hostEl.dataset.cfMounted = '1';
    ensureStyles();

    const extId = hostEl.dataset.cfNativeHost || 'cat-farm';
    const uiState = {
      data: null,
      selectedKey: '1,1',
      openPanel: '', // '' | 'shop' | 'facility' | 'collection' | 'logs' | 'poster'
      shopTab: 'buy', // 'buy' | 'sell'
      logFilter: 'all',
      selectedLogIds: new Set(),
      transplantFrom: '',
      editingName: false,
      nameDraft: '',
      noteDraft: '',
      qqDraft: '',
      posterUrl: '',
      noticeMsg: '',
      noticeErr: false,
      noticeTimer: null,
      busy: false,
      cropFontSize: (() => {
        try {
          const n = Number(window.localStorage?.getItem('cf_crop_font_px'));
          if (Number.isFinite(n) && n >= 10 && n <= 18) return Math.round(n);
        } catch {}
        return 13;
      })(),
    };

    const callExt = (action, payload = {}) => api('/api/extensions/action', 'POST', { id: extId, action, payload });

    async function ensureAssets() {
      if (window.__catFarmAssetsCache && Object.keys(window.__catFarmAssetsCache).length > 0) return;
      try {
        const r = await callExt('uiAssets');
        if (r?.ok && r?.result?.assets && typeof r.result.assets === 'object') {
          window.__catFarmAssetsCache = r.result.assets;
          render();
        }
      } catch {}
    }

    function hideNoticeDom() {
      const toastEl = hostEl.querySelector('[data-cf-toast]');
      if (toastEl && !uiState.transplantFrom) {
        toastEl.classList.add('is-hidden');
      }
    }

    function setNotice(msg, isErr = false) {
      if (uiState.noticeTimer) {
        clearTimeout(uiState.noticeTimer);
        uiState.noticeTimer = null;
      }
      uiState.noticeMsg = msg || '';
      uiState.noticeErr = Boolean(isErr);
      if (msg && typeof showConsoleToast === 'function') showConsoleToast(msg, isErr ? 'err' : 'ok');
      if (uiState.noticeMsg && !uiState.transplantFrom) {
        uiState.noticeTimer = setTimeout(() => {
          uiState.noticeMsg = '';
          uiState.noticeTimer = null;
          hideNoticeDom();
        }, 5000);
      }
    }

    function getTier(q) {
      const tiers = uiState.data?.catalog?.qualityTiers || [];
      return tiers.find((t) => q >= t.min && q <= t.max) || tiers[0] || { star: 1, starsText: '★', label: '普通', priceMult: 1, color: '#94a3b8' };
    }

    function evalLivePlant(plant, crops) {
      if (!plant || !plant.germinated) return { sellable: false, price: 0, reason: '未萌发' };
      const crop = crops?.[plant.cropId];
      if (!crop) return { sellable: false, price: 0, reason: '未知' };
      if ((plant.naturalHours || 0) < 6) return { sellable: false, price: 0, reason: `需自然≥6h(当前${Number(plant.naturalHours || 0).toFixed(1)}h)` };
      if ((plant.health || 0) < 40) return { sellable: false, price: 0, reason: `需健康≥40(当前${Math.round(plant.health || 0)})` };
      const tier = getTier(plant.qualityScore);
      const growthFactor = Math.min(2, 1 + (plant.naturalHours - 6) / 42);
      const price = Math.max(1, Math.floor(crop.liveBasePrice * growthFactor * (plant.health / 100) * (tier.priceMult || 1)));
      return { sellable: true, price, tier };
    }

    function isAdj(x, y) {
      const tiles = uiState.data?.state?.tiles || {};
      return [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([nx, ny]) => Boolean(tiles[`${nx},${ny}`]?.unlocked));
    }

    function syncFarmNameToSettings(newName, persist = false) {
      const cleanName = String(newName || '').trim();
      if (!cleanName) return;
      const inp = document.querySelector(`#extCapsulePage [data-ext-form="${cssAttrEsc(extId)}"] [data-ext-field="farmName"]`);
      if (inp && inp.value !== cleanName) inp.value = cleanName;
      const ta = document.querySelector(`#extCapsulePage [data-ext-json-input="${cssAttrEsc(extId)}"]`);
      if (ta) {
        try {
          const parsed = JSON.parse(ta.value || '{}');
          if (parsed && typeof parsed === 'object') {
            parsed.farmName = cleanName;
            ta.value = JSON.stringify(parsed, null, 2);
          }
        } catch {}
      }
      const extObj = window.__installedExtensionsMap?.get?.(extId);
      if (extObj) {
        if (!extObj.config || typeof extObj.config !== 'object') extObj.config = {};
        extObj.config.farmName = cleanName;
      }
      if (persist) {
        void api('/api/extensions/config', 'POST', { id: extId, config: { farmName: cleanName } }).catch(() => {});
      }
    }

    async function loadState(quiet = true) {
      try {
        const r = await callExt('uiState');
        if (r?.ok && r?.result?.state) {
          uiState.data = r.result;
          if (!uiState.data.state.tiles[uiState.selectedKey]) uiState.selectedKey = '1,1';
          syncFarmNameToSettings(r.result.state.farmName, false);
          if (!quiet) setNotice('农场状态已刷新');
          render();
        } else {
          hostEl.innerHTML = `<div class="meta err">加载互动农场失败：${esc(r?.error || '未知错误')}</div>`;
        }
      } catch (err) {
        hostEl.innerHTML = `<div class="meta err">加载互动农场异常：${esc(err?.message || err)}</div>`;
      }
    }

    async function runUiAction(type, payload = {}) {
      if (uiState.busy) return;
      uiState.busy = true;
      try {
        const r = await callExt('uiAction', { type, ...payload });
        const out = r?.result;
        if (out?.statePayload) uiState.data = out.statePayload;
        if (type === 'rename' && out?.ok && out?.statePayload?.state?.farmName) {
          syncFarmNameToSettings(out.statePayload.state.farmName, true);
        }
        if (out?.moodDelta) {
          void api('/api/companion/mood', 'POST', { ...out.moodDelta, source: 'cat-farm' }).catch(() => {});
        }
        if (out?.message) setNotice(out.message, !out.ok);
        if (uiState.openPanel === 'poster') void loadPoster();
        render();
      } catch (err) {
        setNotice(err?.message || '操作失败', true);
        render();
      } finally {
        uiState.busy = false;
      }
    }

    async function loadPoster() {
      try {
        const r = await callExt('uiPoster');
        if (r?.ok && r?.result?.dataUrl) {
          uiState.posterUrl = r.result.dataUrl;
          render();
        }
      } catch {}
    }

    function renderSelectedTileDetail(d, lvSpec) {
      const s = d.state;
      const t = s.tiles[uiState.selectedKey] || s.tiles['1,1'];
      if (!t) return { title: '🌱 地块详情', badge: '', body: '' };
      const cLbl = fmtCoord(t.x, t.y);
      let badge = '';
      let body = '';

      if (!t.unlocked) {
        const adj = isAdj(t.x, t.y);
        const canSlot = d.unlockedCount < lvSpec.maxUnlockedTiles;
        badge = adj && canSlot ? '<span class="cf-pill y">可开垦</span>' : '<span class="cf-pill">未开垦</span>';
        body = `<div class="cf-box">
          <div class="row" style="justify-content:space-between"><strong>🌿 未开垦草地 (${cLbl})</strong><span class="meta">已开垦 ${d.unlockedCount}/${lvSpec.maxUnlockedTiles}</span></div>
          <div class="meta">升级农场只提升可开垦上限，须与已开垦地块上下左右相邻逐格开垦。</div>
          ${adj && canSlot && d.nextTileCost
            ? `<div><button type="button" class="small primary" data-cf-act="unlock" data-coord="${t.key}">⛏️ 花费 ${d.nextTileCost} 猫币开垦此格</button></div>`
            : `<div class="meta">${!canSlot ? '当前等级已达开垦上限，请先升级农场。' : '请先开垦相邻地块（带金色虚线框的草地）。'}</div>`}
        </div>`;
      } else if (t.plant) {
        const p = t.plant;
        const crop = d.catalog.crops[p.cropId];
        const tier = getTier(p.qualityScore);
        const pot = t.potId ? d.catalog.pots[t.potId] : null;
        const bagPots = Object.entries(s.potInventory || {}).filter(([, c]) => c > 0);
        badge = `<span class="cf-pill" style="color:${tier.color};background:rgba(255,255,255,0.9)">${tier.starsText} ${Math.round(p.qualityScore)}分</span>`;
        body = `<div class="cf-box">
          <div class="row" style="justify-content:space-between"><strong>🌱 ${esc(crop.name)} · ${esc(tier.label)}</strong><span class="meta">健康 ${Math.round(p.health)} · 阶段 ${p.stage}/3</span></div>
          <div class="meta">湿度 ${Math.round(t.moisture)}% (适 ${crop.moisture[0]}–${crop.moisture[1]}) · 自然 ${p.naturalHours.toFixed(1)}h · 授粉 ${p.pollinatedCharges}/3 · 盆 [${esc(pot?.name || '无')}]</div>
          <div class="row" style="gap:5px;flex-wrap:wrap">
            <button type="button" class="small" data-cf-act="water" data-target="${t.key}">💧 补水</button>
            <button type="button" class="small" data-cf-act="drain" data-coord="${t.key}" data-amount="20">🧽 排水</button>
            ${p.harvestReadyRounds > 0 ? `<button type="button" class="small primary" data-cf-act="harvest" data-target="${t.key}">🧺 收获×${p.harvestReadyRounds}</button>` : ''}
            <button type="button" class="small" data-cf-act="fertilize" data-coord="${t.key}" data-portions="1">🧪 施肥(${s.fertilizer})</button>
            <button type="button" class="small" data-cf-cmd="start-transplant" data-coord="${t.key}">🔀 移栽</button>
            <button type="button" class="small" data-cf-act="collection" data-sub="收藏" data-arg1="${t.key}">📖 收藏</button>
            <button type="button" class="small" data-cf-act="sell" data-args="株,${t.key}">💰 卖活株</button>
            <button type="button" class="small is-subtle-danger" data-cf-act="remove" data-coord="${t.key}">🗑️ 铲除</button>
          </div>
          ${s.level >= 2 ? `<div class="row" style="gap:6px"><span class="meta">0-Token 滴灌：</span><button type="button" class="small" data-cf-act="irrigate" data-target="${t.key}" data-mode="${t.irrigation?.enabled ? '关' : '60'}">${t.irrigation?.enabled ? '关闭自动灌溉' : '开启低于60%补水'}</button></div>` : ''}
          ${t.potId ? `<div><button type="button" class="small" data-cf-act="remove_pot" data-coord="${t.key}">🪴 收回「${esc(pot?.name || '')}」</button></div>` : (bagPots.length ? `<div class="row" style="gap:5px;flex-wrap:wrap">${bagPots.map(([pid, cnt]) => `<button type="button" class="small" data-cf-act="place_pot" data-pot="${pid}" data-coord="${t.key}">🪴 放${esc(d.catalog.pots[pid]?.name || pid)}(${cnt})</button>`).join('')}</div>` : '')}
        </div>`;
      } else {
        const bagPots = Object.entries(s.potInventory || {}).filter(([, c]) => c > 0);
        badge = `<span class="cf-pill g">湿度 ${Math.round(t.moisture)}%</span>`;
        const cropCards = Object.values(d.catalog.crops).map((c) => {
          const ok = s.level >= c.unlockLevel;
          const packs = s.seedPacks[c.id] || 0;
          return `<div class="cf-item${ok ? '' : ' is-lock'}">
            <div class="row" style="justify-content:space-between"><strong>${esc(c.name)}</strong><span class="meta">${ok ? (packs ? `包×${packs}` : `${c.seedPrice}币`) : `Lv.${c.unlockLevel}`}</span></div>
            <div class="meta">水 ${c.moisture[0]}-${c.moisture[1]} · 光 ${c.light[0]}-${c.light[1]}</div>
            <button type="button" class="small ${ok ? 'primary' : ''}" ${ok ? '' : 'disabled'} data-cf-act="plant" data-crop="${c.id}" data-coord="${t.key}">🌱 播种</button>
          </div>`;
        }).join('');
        body = `<div class="cf-box">
          <div class="row" style="justify-content:space-between"><strong>🟫 空闲良田 (${cLbl})</strong><span class="meta">盆 [${esc(t.potId ? d.catalog.pots[t.potId]?.name : '无')}] · 落叶 ${t.leaves}</span></div>
          <div class="row" style="gap:5px;flex-wrap:wrap">
            <button type="button" class="small" data-cf-act="water" data-target="${t.key}">💧 补水</button>
            ${t.potId ? `<button type="button" class="small" data-cf-act="remove_pot" data-coord="${t.key}">🪴 收回花盆</button>` : bagPots.map(([pid, cnt]) => `<button type="button" class="small" data-cf-act="place_pot" data-pot="${pid}" data-coord="${t.key}">🪴 放${esc(d.catalog.pots[pid]?.name || pid)}(${cnt})</button>`).join('')}
          </div>
          <div class="cf-catalog">${cropCards}</div>
        </div>`;
      }
      return { title: `🌱 地块详情 · ${cLbl}`, badge, body };
    }

    function render() {
      const d = uiState.data;
      if (!d || !d.state) return;
      const s = d.state;
      const dl = d.daylight;
      const lvSpec = d.catalog.levels[s.level] || d.catalog.levels[1];
      const nextLv = d.nextLevel;
      const best = Math.max(d.rating, s.peakRating || 0);
      const pct = nextLv ? Math.min(100, Math.round((best / nextLv.requiredRating) * 100)) : 100;
      const autoMap = { off: '纯手动 · 0 Token', 'ai-patrol': '宠物主动提醒 · 限频' };
      const sm = d.systemMood || { valence: 12, arousal: 48, qualityBonusPct: 0, mood: { icon: '😌', label: '平静自然' } };
      const bonusTxt = sm.qualityBonusPct > 0 ? ` · 品质+${sm.qualityBonusPct}%` : '';
      const assets = window.__catFarmAssetsCache || {};
      const isNight = !dl.isDay;
      const cols = d.grid?.cols || 5;
      const rows = d.grid?.rows || 4;
      const maxTiles = d.grid?.maxTiles || (cols * rows);
      const catnipStock = Object.values(s.basket || {}).filter((e) => e?.cropId === 'catnip').reduce((acc, e) => acc + (e.count || 0), 0);

      const cellsHtml = [];
      for (let y = 1; y <= rows; y += 1) {
        for (let x = 1; x <= cols; x += 1) {
          const k = `${x},${y}`;
          const t = s.tiles[k];
          if (!t) continue;
          const isSel = uiState.selectedKey === k;
          const cLbl = fmtCoord(x, y);

          if (!t.unlocked) {
            const adj = isAdj(x, y);
            const canSlot = d.unlockedCount < lvSpec.maxUnlockedTiles;
            const hl = adj && canSlot;
            const grassUrl = assets['tex-grass'] || '';
            const grassLayer = grassUrl
              ? `<span class="cf-cell-grass-bg ${hl ? '' : 'is-gray'}" style="background-image:url('${grassUrl}')"></span>`
              : '';
            const costLbl = hl && d.nextTileCost ? `⛏️ ${d.nextTileCost}币` : (canSlot ? '待相邻' : `Lv.${Math.min(4, s.level + 1)}`);
            cellsHtml.push(`
              <div class="cf-zen-cell ${hl ? 'is-unlockable' : 'is-locked'} ${isSel ? 'is-sel' : ''}" data-cf-tile="${k}">
                ${grassLayer}
                <div class="cf-cell-top"><span class="cf-cell-coord">${cLbl}</span></div>
                <div class="cf-cell-lock-pill" style="background:${hl ? '#fef3c7' : 'rgba(15,23,42,0.74)'};color:${hl ? '#b45309' : '#e2e8f0'}">${esc(costLbl)}</div>
              </div>`);
            continue;
          }

          const moist = Math.round(t.moisture);
          const soilAsset = moist < 32 ? assets['tex-soil-dry'] : (moist > 76 ? assets['tex-soil-wet'] : assets['tex-soil-moist']);
          const soilBgStyle = soilAsset
            ? `style="background-image:url('${soilAsset}')"`
            : `style="background:${moist < 32 ? '#ca8a04' : (moist > 76 ? '#451a03' : '#92400e')}"`;
          const p = t.plant;
          const crop = p ? d.catalog.crops[p.cropId] : null;
          const tier = p ? getTier(p.qualityScore) : null;
          const pot = t.potId ? d.catalog.pots[t.potId] : null;
          const isTarget = Boolean(uiState.transplantFrom && !p);

          let badgeHtml = '';
          if (p) {
            if (p.harvestReadyRounds > 0) badgeHtml = `<div class="cf-cell-badge ready cf-harvest-pop">🧺 ×${p.harvestReadyRounds}</div>`;
            else if (p.wilted) badgeHtml = '<div class="cf-cell-badge wilted">🥀 打蔫</div>';
            else if (crop && t.moisture < crop.moisture[0]) badgeHtml = '<div class="cf-cell-badge dry">💧 缺水</div>';
          }

          const potImgUrl = assets['icon-zen-pot'] || assets['prop-pot'] || '';
          const spriteKey = p ? (!p.germinated ? 'crop-seedling' : (p.stage === 0 ? 'crop-sprout' : `crop-${p.cropId}`)) : '';
          const cropImgUrl = spriteKey ? assets[spriteKey] : '';
          const cropSize = p ? (!p.germinated ? 34 : (p.stage === 0 ? 42 : (p.stage === 1 ? 50 : (p.stage === 2 ? 56 : 62)))) : 0;

          let stageVisual = '';
          if (p && crop) {
            const potHtml = potImgUrl ? `<img class="cf-cell-pot" src="${potImgUrl}" alt="pot" />` : '';
            const cropHtml = cropImgUrl
              ? `<img class="cf-cell-crop ${p.germinated && !p.wilted ? 'cf-sway' : ''} ${p.wilted ? 'is-wilted' : ''}" src="${cropImgUrl}" style="width:${cropSize}px;height:${cropSize}px" alt="${esc(crop.name)}" />`
              : `<div class="cf-cell-crop ${p.germinated && !p.wilted ? 'cf-sway' : ''}">${renderFallbackCropSvg(p, crop, 46)}</div>`;
            stageVisual = `<div class="cf-cell-stage">${potHtml}${cropHtml}</div>`;
          } else if (pot && potImgUrl) {
            stageVisual = `<div class="cf-cell-stage"><img class="cf-cell-pot" src="${potImgUrl}" alt="${esc(pot.name)}" /></div>`;
          } else {
            stageVisual = '<div class="cf-cell-stage"></div>';
          }

          const labelTxt = p && crop ? `${crop.name}${p.germinated ? '' : '(芽)'}` : (pot ? `🪴${pot.name}` : '空闲良田');
          const extrasHtml = (t.irrigation?.enabled || t.leaves >= 3)
            ? `<div class="cf-cell-extras">${t.leaves >= 3 ? `<span class="cf-cell-mini leaf">${t.leaves}</span>` : '<span></span>'}${t.irrigation?.enabled ? '<span class="cf-cell-mini irr">滴</span>' : '<span></span>'}</div>`
            : '';

          cellsHtml.push(`
            <div class="cf-zen-cell is-unlocked ${isSel ? 'is-sel' : ''} ${isTarget ? 'is-target' : ''}" data-cf-tile="${k}" ${soilBgStyle}>
              <div class="cf-cell-top">
                <span class="cf-cell-coord">${cLbl}·${moist}%</span>
                ${tier ? `<span class="cf-cell-star" style="color:${tier.color}">${tier.starsText}</span>` : ''}
              </div>
              ${badgeHtml}
              ${extrasHtml}
              ${stageVisual}
              <div class="cf-cell-name">${esc(labelTxt)}</div>
            </div>`);
        }
      }

      let panelTitle = '';
      let panelBodyHtml = '';
      if (uiState.openPanel === 'shop') {
        const isSellTab = uiState.shopTab === 'sell';
        panelTitle = '🛒 猫猫货架（购买 / 出售）';
        const subTabsHtml = `<div class="cf-subtabs">
          <button type="button" class="cf-subtab-btn ${!isSellTab ? 'is-active' : ''}" data-cf-shop-tab="buy">🛒 购买商店（种子与花盆）</button>
          <button type="button" class="cf-subtab-btn ${isSellTab ? 'is-active' : ''}" data-cf-shop-tab="sell">💰 出售变现（果篮与活株）</button>
        </div>`;

        if (!isSellTab) {
          const seeds = Object.values(d.catalog.crops).map((c) => {
            const ok = s.level >= c.unlockLevel;
            return `<div class="cf-item${ok ? '' : ' is-lock'}"><div class="row" style="justify-content:space-between"><strong>${esc(c.name)}</strong><span class="meta">包 ${s.seedPacks[c.id] || 0}</span></div><div class="meta">${esc(c.desc)}</div><button type="button" class="small" ${ok ? '' : 'disabled'} data-cf-act="buy_seed" data-crop="${c.id}" data-portions="1">${ok ? `买1包 (${c.seedPrice}币)` : `Lv.${c.unlockLevel}`}</button></div>`;
          }).join('');
          const pots = Object.values(d.catalog.pots).map((p) => {
            const ok = s.level >= p.unlockLevel;
            return `<div class="cf-item${ok ? '' : ' is-lock'}"><div class="row" style="justify-content:space-between"><strong>🪴 ${esc(p.name)}</strong><span class="meta">包 ${s.potInventory[p.id] || 0}</span></div><div class="meta">${esc(p.desc)}</div><button type="button" class="small" ${ok ? '' : 'disabled'} data-cf-act="buy_pot" data-pot="${p.id}">${ok ? `买 (${p.price}币)` : `Lv.${p.unlockLevel}`}</button></div>`;
          }).join('');
          panelBodyHtml = `${subTabsHtml}<div class="cf-box"><strong>🌱 购买加速种子包（播种自带 +1h 起步萌发）</strong><div class="cf-catalog">${seeds}</div></div><div class="cf-box"><strong>🪴 购买功能花盆</strong><div class="cf-catalog">${pots}</div></div>`;
        } else {
          const basketCards = d.basket.items.map((it) => `<div class="cf-item">
            <div class="row" style="justify-content:space-between"><strong>${esc(it.fruitName)} ×${it.count}</strong><span class="cf-pill y">${'★'.repeat(it.star)}</span></div>
            <div class="meta">单价 ${it.unitPrice} 币 · 小计 ${it.subtotal} 币</div>
            <button type="button" class="small" data-cf-act="sell" data-args="${it.cropId}">卖出此类</button>
          </div>`).join('');
          const basketBox = d.basket.totalCount > 0
            ? `<div class="cf-box"><div class="row" style="justify-content:space-between"><strong>🧺 果篮库存 ${d.basket.totalCount} 件（总估价 ${d.basket.totalValue} 币）</strong><button type="button" class="small primary" data-cf-act="sell" data-args="果篮">💰 一键全部卖出</button></div><div class="cf-catalog">${basketCards}</div></div>`
            : '<div class="cf-box"><span class="meta">🧺 果篮暂空，采收成熟果蔬后可在此按星级高价卖出。</span></div>';

          const plantedTiles = Object.values(s.tiles).filter((t) => t?.unlocked && t?.plant);
          const liveCards = plantedTiles.map((t) => {
            const p = t.plant;
            const crop = d.catalog.crops[p.cropId];
            const ev = evalLivePlant(p, d.catalog.crops);
            const tier = getTier(p.qualityScore);
            return `<div class="cf-item${ev.sellable ? '' : ' is-lock'}">
              <div class="row" style="justify-content:space-between"><strong>${fmtCoord(t.x, t.y)} · ${esc(crop?.name || p.cropId)}</strong><span style="color:${tier.color}">${tier.starsText}</span></div>
              <div class="meta">${ev.sellable ? `活株估价 ${ev.price} 币` : esc(ev.reason)}</div>
              <button type="button" class="small ${ev.sellable ? 'primary' : ''}" ${ev.sellable ? '' : 'disabled'} data-cf-act="sell" data-args="株,${t.key}">${ev.sellable ? `💰 卖出 (${ev.price}币)` : '未达标'}</button>
            </div>`;
          }).join('');
          const liveBox = `<div class="cf-box"><strong>🪴 出售在田活株（花盆保留在原格）</strong>${plantedTiles.length ? `<div class="cf-catalog">${liveCards}</div>` : '<span class="meta">当前田间暂无在种植株。</span>'}</div>`;
          panelBodyHtml = `${subTabsHtml}${basketBox}${liveBox}`;
        }
      } else if (uiState.openPanel === 'facility') {
        const selLabel = fmtKey(uiState.selectedKey);
        panelTitle = `🛠️ 设施与堆肥（选中格 ${selLabel}）`;
        const facs = Object.values(d.catalog.facilities).map((f) => {
          const slot = s.facilities[f.id] || {};
          const ok = s.level >= f.unlockLevel;
          const btn = !slot.built
            ? `<button type="button" class="small primary" ${ok ? '' : 'disabled'} data-cf-act="facility" data-fac-act="建" data-facility="${f.id}" data-coord="${uiState.selectedKey}">${ok ? `建造 (${f.cost}币)` : `Lv.${f.unlockLevel}`}</button>`
            : `<button type="button" class="small" data-cf-act="facility" data-fac-act="${slot.enabled ? '关' : '开'}" data-facility="${f.id}">${slot.enabled ? '暂停' : '启用'}</button>${(f.id === 'shade' || f.id === 'grow_light') ? `<button type="button" class="small" data-cf-act="facility" data-fac-act="移" data-facility="${f.id}" data-coord="${uiState.selectedKey}">移至(${selLabel})</button>` : ''}`;
          return `<div class="cf-item"><div class="row" style="justify-content:space-between"><strong>${esc(f.name)}</strong><span class="meta">${slot.built ? (slot.enabled ? '启用中' : '已停用') : '未建造'}</span></div><div class="meta">${esc(f.desc)}${slot.built && (f.id === 'shade' || f.id === 'grow_light') ? ` · 位于(${fmtCoord(slot.x, slot.y)})` : ''}</div><div class="row" style="gap:6px">${btn}</div></div>`;
        }).join('');
        panelBodyHtml = `<div class="cf-box"><div class="row" style="justify-content:space-between"><strong>♻️ 落叶 ${d.todo.totalLeaves} 份 · 肥料 ${s.fertilizer} 份</strong><button type="button" class="small primary" data-cf-act="compost" data-target="落叶">♻️ 落叶全堆肥</button></div><div class="meta">启用 Lv.2 堆肥桶后，每 3 份落叶合成 1 份肥料。</div></div><div class="cf-box"><strong>🏗️ 设施管理</strong><div class="cf-catalog">${facs}</div></div>`;
      } else if (uiState.openPanel === 'collection') {
        const cap = lvSpec.collectionCap;
        const selLabel = fmtKey(uiState.selectedKey);
        panelTitle = `📖 植物标本册 (${s.collection.length}/${cap})`;
        const items = s.collection.length === 0
          ? '<div class="meta">标本册为空，可在右侧地块详情中把满星作物永久珍藏进来。</div>'
          : `<div class="cf-catalog">${s.collection.map((it, idx) => {
              const c = d.catalog.crops[it.cropId];
              const tier = getTier(it.qualityScore);
              return `<div class="cf-item"><div class="row" style="justify-content:space-between"><strong>${esc(c?.name || it.cropId)}</strong><span style="color:${tier.color}">${tier.starsText}</span></div><div class="meta">品质 ${Math.round(it.qualityScore)} · 阶段 ${it.stage}/3</div><button type="button" class="small primary" data-cf-act="collection" data-sub="放回" data-arg1="${idx + 1}" data-arg2="${uiState.selectedKey}">放回 (${selLabel})</button></div>`;
            }).join('')}</div>`;
        panelBodyHtml = `<div class="cf-box">${items}</div>`;
      } else if (uiState.openPanel === 'logs') {
        panelTitle = '📒 主人与猫猫的共同日志';
        const allLogs = Array.isArray(d.logs) ? d.logs : [];
        const unreadOwnerCnt = Number(d.unreadLogsForOwner) || 0;
        const unreadCatCnt = Number(d.unreadLogsForCat) || 0;
        const unreadOwnerIds = new Set(
          allLogs.filter((it) => it && !it.readByOwner && it.id).map((it) => String(it.id)),
        );
        for (const sid of [...uiState.selectedLogIds]) {
          if (!unreadOwnerIds.has(sid)) uiState.selectedLogIds.delete(sid);
        }
        const filter = uiState.logFilter || 'all';
        const filtered = filter === 'unread'
          ? allLogs.filter((item) => !item.readByOwner)
          : (filter === 'cat_unread'
            ? allLogs.filter((item) => !item.readByCat)
            : (filter === 'all' ? allLogs : allLogs.filter((item) => item.actor === filter)));
        const visibleSlice = filtered.slice(0, 30);
        const visibleUnreadIds = visibleSlice.filter((it) => !it.readByOwner && it.id).map((it) => String(it.id));
        const allVisibleSelected = visibleUnreadIds.length > 0
          && visibleUnreadIds.every((id) => uiState.selectedLogIds.has(id));
        const actorMap = {
          owner: { label: '主人', icon: '🧑', color: '#38bdf8' },
          cat: { label: '猫猫', icon: '🐱', color: '#f59e0b' },
          farm: { label: '农场', icon: '🌿', color: '#22c55e' },
        };
        const filterBtns = [
          { id: 'all', label: `全部 (${allLogs.length})` },
          { id: 'unread', label: `未读 (${unreadOwnerCnt})` },
          { id: 'cat_unread', label: `🐱 猫未读 (${unreadCatCnt})` },
          { id: 'owner', label: '主人' },
          { id: 'cat', label: '猫猫' },
          { id: 'farm', label: '农场' },
        ].map((f) => `<button type="button" class="small ${filter === f.id ? 'primary' : ''}" data-cf-log-filter="${f.id}">${f.label}</button>`).join('');
        const logRows = !visibleSlice.length
          ? '<div class="meta" style="margin-top:8px">暂时还没有符合条件的记录～</div>'
          : `<div class="cf-list" style="display:flex;flex-direction:column;gap:6px">${visibleSlice.map((it) => {
              const info = actorMap[it.actor] || { label: it.actor || '记录', icon: '📝', color: '#94a3b8' };
              const tsVal = it.at || it.ts;
              const tsStr = tsVal ? new Date(tsVal).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
              const actTag = it.actionTag || '📝 动态';
              const logId = String(it.id || '');
              const seqLabel = it.seq ? `#${it.seq}` : '';
              const readBadge = !it.readByOwner && !it.readByCat
                ? '<span class="cf-pill y" style="font-size:10px">🔴 主人未读</span><span class="cf-pill b" style="font-size:10px">🐱 猫未读</span>'
                : (!it.readByOwner
                  ? '<span class="cf-pill y" style="font-size:10px">🔴 主人未读</span>'
                  : (!it.readByCat
                    ? '<span class="cf-pill b" style="font-size:10px">🐱 猫未读</span>'
                    : '<span class="cf-pill g" style="font-size:10px">✓ 双方已读</span>'));
              const selectBox = !it.readByOwner && logId
                ? `<input type="checkbox" data-cf-log-select="${esc(logId)}" ${uiState.selectedLogIds.has(logId) ? 'checked' : ''} style="cursor:pointer;margin-right:4px;vertical-align:middle" />`
                : '';
              const markOneBtn = !it.readByOwner && logId
                ? `<button type="button" class="small" data-cf-cmd="mark-one-read" data-log-id="${esc(logId)}">✓ 已读</button>`
                : '';
              return [
                '<div class="cf-item"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap">',
                `<span style="font-size:12px">${selectBox}${seqLabel ? `<span class="cf-pill" style="font-size:10px;padding:1px 5px">${esc(seqLabel)}</span> ` : ''}<strong style="color:${info.color}">${info.icon} ${esc(info.label)}</strong> <span class="cf-pill" style="font-size:10px;padding:1px 6px">${esc(actTag)}</span> ${esc(it.summary || '')}</span>`,
                `<span class="row" style="gap:4px">${readBadge}${markOneBtn}<span class="meta">${esc(tsStr)} · ${esc(it.source || '')}</span></span>`,
                '</div></div>',
              ].join('');
            }).join('')}</div>`;
        const toolbarReadBtns = unreadOwnerCnt > 0
          ? [
              visibleUnreadIds.length > 0
                ? `<button type="button" class="small" data-cf-cmd="toggle-select-unread-logs">${allVisibleSelected ? '取消全选' : '全选当前未读'}</button>`
                : '',
              uiState.selectedLogIds.size > 0
                ? `<button type="button" class="small primary" data-cf-cmd="mark-selected-read">☑️ 标选中已读 (${uiState.selectedLogIds.size})</button>`
                : '',
              '<button type="button" class="small primary" data-cf-act="mark_logs_read">✅ 全部标已读</button>',
            ].join(' ')
          : '<span class="meta">✓ 主人已全部阅读</span>';
        panelBodyHtml = [
          '<div class="cf-box">',
          `<div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px"><div class="row" style="gap:6px;flex-wrap:wrap">${filterBtns}</div><div class="row" style="gap:6px;flex-wrap:wrap">${toolbarReadBtns}</div></div>`,
          `<div class="row" style="gap:6px;flex-wrap:wrap"><input type="text" class="cf-inline-input" style="flex:1;min-width:160px" maxlength="60" data-cf-note-input placeholder="给猫猫和自己留一句小记（1–60字）" value="${esc(uiState.noteDraft)}" /><button type="button" class="small primary" data-cf-cmd="note-submit">✏️ 记一笔</button></div>`,
          logRows,
          '</div>',
        ].join('');
      } else if (uiState.openPanel === 'poster') {
        panelTitle = '📸 实拍海报与定时条件巡园';
        const ec = d.effectiveConfig || {};
        const mode = ec.autoCareMode || 'off';
        const pTimes = Array.isArray(ec.patrolTimes) ? ec.patrolTimes.join(',') : '09:00,18:00';
        const pCond = ec.patrolCondition || 'on_need';
        const pActs = ec.patrolActions || { water: true, harvest: false, compost: false };
        const pRep = ec.patrolReportMode || 'photo_text';
        panelBodyHtml = `<div class="cf-box">
            <strong>⏰ 定时 / 条件猫猫主动巡园与汇报</strong>
            <div class="row" style="gap:6px;flex-wrap:wrap">
              <button type="button" class="small ${mode === 'off' ? 'primary' : ''}" data-cf-act="autocare" data-mode="off">关闭 · 纯手动打理 (0 Token)</button>
              <button type="button" class="small ${mode === 'ai-patrol' ? 'primary' : ''}" data-cf-act="autocare" data-mode="ai-patrol">🔔 开启 · 定时/条件巡园汇报</button>
            </div>
            <div class="cf-patrol-grid">
              <div class="cf-field"><span>巡园时刻（逗号分隔）</span><input type="text" class="cf-inline-input" data-cf-patrol-times value="${esc(pTimes)}" placeholder="09:00,18:00" /></div>
              <div class="cf-field"><span>触发条件</span><select class="cf-inline-input" data-cf-patrol-cond>
                <option value="on_need" ${pCond === 'on_need' ? 'selected' : ''}>有待照料才巡</option>
                <option value="always" ${pCond === 'always' ? 'selected' : ''}>到点必巡</option>
                <option value="dry_only" ${pCond === 'dry_only' ? 'selected' : ''}>仅偏干/打蔫</option>
                <option value="ready_only" ${pCond === 'ready_only' ? 'selected' : ''}>仅熟果待收</option>
              </select></div>
              <div class="cf-field"><span>汇报方式</span><select class="cf-inline-input" data-cf-patrol-report>
                <option value="photo_text" ${pRep === 'photo_text' ? 'selected' : ''}>实拍图+战报(0 Token)</option>
                <option value="persona_wake" ${pRep === 'persona_wake' ? 'selected' : ''}>实拍图+唤醒猫猫口头汇报</option>
              </select></div>
            </div>
            <div class="cf-patrol-actions-row">
              <div class="cf-check-group">
                <span class="meta">顺手动作：</span>
                <label class="cf-check-item"><input type="checkbox" data-cf-patrol-act="water" ${pActs.water !== false ? 'checked' : ''} /><span>💧 补水</span></label>
                <label class="cf-check-item"><input type="checkbox" data-cf-patrol-act="harvest" ${pActs.harvest ? 'checked' : ''} /><span>🧺 收获</span></label>
                <label class="cf-check-item"><input type="checkbox" data-cf-patrol-act="compost" ${pActs.compost ? 'checked' : ''} /><span>♻️ 堆肥</span></label>
              </div>
              <div class="row" style="gap:6px;align-items:center">
                <button type="button" class="small primary" data-cf-cmd="save-patrol">💾 保存巡园设置</button>
                <button type="button" class="small" data-cf-act="patrol_now">🐾 立即巡园一次</button>
              </div>
            </div>
          </div>
          <div class="cf-box">
            <div class="row" style="justify-content:space-between;gap:6px;flex-wrap:wrap"><strong>📸 实时户外花园 PNG 海报</strong><div class="row" style="gap:6px;flex-wrap:wrap"><button type="button" class="small" data-cf-cmd="poster">🔄 重拍海报</button>${uiState.posterUrl ? `<a class="small ext-guide-extlink" href="${uiState.posterUrl}" download="cat-farm.png">⬇️ 下载 PNG</a>` : ''}<input type="text" class="cf-inline-input" style="width:130px" data-cf-qq-input placeholder="接收海报 QQ 号" value="${esc(uiState.qqDraft || d.effectiveConfig.ownerQqForWebPhoto || '')}" /><button type="button" class="small primary" data-cf-cmd="send-qq">📤 发到 QQ</button></div></div>
            ${uiState.posterUrl ? `<img class="cf-poster" src="${uiState.posterUrl}" alt="猫猫农场实拍海报" />` : '<div class="meta">正在渲染高清实拍 PNG…</div>'}
          </div>`;
      }

      const floatingPanelHtml = uiState.openPanel
        ? `<div class="cf-modal-backdrop" data-cf-backdrop="1">
            <div class="cf-hud-glass cf-modal-sheet">
              <div class="row" style="justify-content:space-between;border-bottom:1px solid rgba(255,255,255,0.14);padding-bottom:6px">
                <strong>${esc(panelTitle)}</strong>
                <button type="button" class="small" data-cf-cmd="close-panel">✕ 关闭</button>
              </div>
              <div class="cf-drawer-scroll">${panelBodyHtml}</div>
            </div>
          </div>`
        : '';

      const titleHtml = uiState.editingName
        ? `<input type="text" class="cf-inline-input" style="width:148px" maxlength="24" data-cf-rename-input placeholder="新名称（1–24字）" value="${esc(uiState.nameDraft)}" />
           <button type="button" class="small primary" data-cf-cmd="rename-save">保存</button>
           <button type="button" class="small" data-cf-cmd="rename-cancel">取消</button>`
        : `<strong style="font-size:15.5px">🐾 ${esc(s.farmName)}</strong>
           <button type="button" class="small" data-cf-cmd="rename" title="修改农场名称">✏️</button>`;

      const msgSlotHtml = uiState.transplantFrom
        ? `<div class="cf-hud-toast is-ok" data-cf-toast="1"><span class="cf-msg-text">🌱 请点击左侧空闲已开垦地块作为 ${esc(fmtKey(uiState.transplantFrom))} 的移栽目标</span><button type="button" class="small" style="pointer-events:auto" data-cf-cmd="cancel-transplant">取消</button></div>`
        : `<div class="cf-hud-toast ${uiState.noticeMsg ? (uiState.noticeErr ? 'is-err' : 'is-ok') : 'is-hidden'}" data-cf-toast="1"><span class="cf-msg-text">${uiState.noticeMsg ? `${uiState.noticeErr ? '⚠️ ' : '🐾 '}${esc(uiState.noticeMsg)}` : ''}</span></div>`;

      const bgImgUrl = assets[isNight ? 'outdoor-bg-night' : 'outdoor-bg-day'] || '';
      const notebookUrl = assets['icon-notebook'] || '';
      const shelfUrl = assets['icon-shelf'] || '';
      const catnipDesc = '消耗 1 束自种猫薄荷：提升内置系统心情（愉悦 +6 / 活力 +4，3小时冷却），并激活「薄荷暴击」让下次采收品质 +10、产量 +1！';
      const tileDetail = renderSelectedTileDetail(d, lvSpec);

      hostEl.innerHTML = `<div class="cf-game-viewport ${isNight ? 'is-night' : ''}" style="--cf-crop-font:${uiState.cropFontSize}px">
        ${bgImgUrl ? `<img class="cf-zen-bg" src="${bgImgUrl}" alt="户外花园背景" />` : ''}
        <div class="cf-zen-bg-scrim"></div>
        <div class="cf-hud-glass cf-hud-topbar">
          <div class="cf-hud-topbar-left">
            ${titleHtml}
            <span class="cf-pill y">Lv.${s.level} ${esc(lvSpec.name)}</span>
            ${nextLv ? `<button type="button" class="small primary" data-cf-act="upgrade">⬆ 升Lv.${nextLv.level}(${nextLv.upgradeCost}币)</button>` : ''}
            <span class="cf-pill g">已开垦 ${d.unlockedCount}/${maxTiles}格</span>
          </div>
          <div class="cf-hud-topbar-right">
            <span class="cf-pill">${esc(autoMap[d.effectiveConfig.autoCareMode] || '纯手动')}</span>
            <span class="cf-font-ctrl" title="调节农田作物与坐标字体大小"><span>字</span><button type="button" data-cf-cmd="font-dec" ${uiState.cropFontSize <= 10 ? 'disabled' : ''}>A-</button><span>${uiState.cropFontSize}px</span><button type="button" data-cf-cmd="font-inc" ${uiState.cropFontSize >= 18 ? 'disabled' : ''}>A+</button></span>
            <button type="button" class="small" data-cf-cmd="refresh">🔄 刷新</button>
            <button type="button" class="small" data-cf-cmd="hot-reload" title="原地重载沙箱扩展与控制台页面，无需禁用插件">⚡ 重载界面</button>
            <button type="button" class="small" data-cf-cmd="open-browser">🌐 独立窗口 ↗</button>
          </div>
        </div>
        ${msgSlotHtml}
        <div class="cf-zen-main">
          <div class="cf-zen-stage">
            <div class="cf-zen-grid">${cellsHtml.join('')}</div>
          </div>
          <div class="cf-zen-right-dock">
            <div class="cf-hud-glass cf-dock-card cf-dock-top">
              <div class="cf-kpi-grid">
                <div class="cf-kpi-box"><span class="cf-kpi-lbl">💰 猫币</span><span class="cf-kpi-val">${s.coins}</span></div>
                <div class="cf-kpi-box"><span class="cf-kpi-lbl">🧪 肥料</span><span class="cf-kpi-val">${s.fertilizer} 份</span></div>
                <div class="cf-kpi-box is-btn" data-cf-open-shop="sell" title="点击打开出售变现"><span class="cf-kpi-lbl">🧺 果篮(点击卖)</span><span class="cf-kpi-val">${d.basket.totalCount}件·${d.basket.totalValue}币</span></div>
                <div class="cf-kpi-box"><span class="cf-kpi-lbl">${dl.isDay ? `☀️ ${esc(dl.label)}` : '🌙 夜晚'}</span><span class="cf-kpi-val">光照 ${dl.light}</span></div>
              </div>
              <div class="row" style="justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
                <div class="row" style="gap:6px;align-items:center">
                  <span class="meta" style="color:rgba(241,245,249,0.92)">🌿 评级 <strong>${d.rating}</strong>${nextLv ? `/${nextLv.requiredRating}` : '(满)'}</span>
                  <span class="cf-prog"><span style="width:${pct}%"></span></span>
                  <span class="cf-pill">${esc(sm.mood?.icon || '😌')} ${esc(sm.mood?.label || '平静自然')}${bonusTxt}</span>
                </div>
                <div class="row" style="gap:5px;align-items:center">
                  ${s.cat?.catnipBuff ? '<span class="cf-pill g">✨ 下次采收暴击中</span>' : ''}
                  <span class="cf-tip-wrap">
                    <button type="button" class="small" data-cf-act="feed" title="${esc(catnipDesc)}">🌿 喂薄荷${catnipStock > 0 ? `(×${catnipStock})` : ''} ⓘ</button>
                    <span class="cf-tip-bubble"><strong>🌿 喂食自种猫薄荷效果说明</strong><br/>${esc(catnipDesc)}</span>
                  </span>
                </div>
              </div>
            </div>
            <div class="cf-hud-glass cf-dock-card">
              <div class="row" style="gap:6px;flex-wrap:wrap">
                <button type="button" class="small" style="flex:1" data-cf-act="water" data-target="">💧 智能补水</button>
                <button type="button" class="small primary" style="flex:1" data-cf-act="harvest" data-target="">🧺 一键收获</button>
                <button type="button" class="small ${d.basket.totalCount > 0 ? 'primary' : ''}" style="flex:1" data-cf-open-shop="sell">💰 出售变现${d.basket.totalCount > 0 ? `(+${d.basket.totalValue})` : ''}</button>
              </div>
              <div class="cf-flat-grid">
                <button type="button" class="cf-flat-btn ${uiState.openPanel === 'logs' ? 'is-open' : ''}" data-cf-open-panel="logs">
                  ${notebookUrl ? `<img src="${notebookUrl}" alt="共同日志" />` : '<span class="cf-flat-ico">📒</span>'}
                  <span class="cf-flat-lbl">日志(${(d.logs || []).length})${d.unreadLogsForOwner > 0 ? `·新${d.unreadLogsForOwner}` : ''}</span>
                </button>
                <button type="button" class="cf-flat-btn ${uiState.openPanel === 'shop' && uiState.shopTab === 'buy' ? 'is-open' : ''}" data-cf-open-shop="buy">
                  ${shelfUrl ? `<img src="${shelfUrl}" alt="购买货架" />` : '<span class="cf-flat-ico">🛒</span>'}
                  <span class="cf-flat-lbl">购买商店</span>
                </button>
                <button type="button" class="cf-flat-btn ${uiState.openPanel === 'facility' ? 'is-open' : ''}" data-cf-open-panel="facility">
                  <span class="cf-flat-ico">🛠️</span>
                  <span class="cf-flat-lbl">设施·堆肥</span>
                </button>
                <button type="button" class="cf-flat-btn ${uiState.openPanel === 'collection' ? 'is-open' : ''}" data-cf-open-panel="collection">
                  <span class="cf-flat-ico">📖</span>
                  <span class="cf-flat-lbl">标本(${s.collection.length})</span>
                </button>
                <button type="button" class="cf-flat-btn ${uiState.openPanel === 'poster' ? 'is-open' : ''}" data-cf-open-panel="poster">
                  <span class="cf-flat-ico">📸</span>
                  <span class="cf-flat-lbl">海报·提醒</span>
                </button>
              </div>
            </div>
            <div class="cf-hud-glass cf-dock-card cf-tile-embedded">
              <div class="row" style="justify-content:space-between;border-bottom:1px solid rgba(255,255,255,0.14);padding-bottom:5px">
                <strong>${esc(tileDetail.title)}</strong>
                ${tileDetail.badge}
              </div>
              <div class="cf-drawer-scroll">${tileDetail.body}</div>
            </div>
          </div>
        </div>
        ${floatingPanelHtml}
      </div>`;
    }

    function submitInlineRename() {
      const inp = hostEl.querySelector('[data-cf-rename-input]');
      const next = String(inp ? inp.value : uiState.nameDraft).trim();
      if (!next) {
        setNotice('农场名称不能为空（1–24 字）', true);
        render();
        return;
      }
      uiState.editingName = false;
      void runUiAction('rename', { name: next });
    }

    function submitInlineNote() {
      const inp = hostEl.querySelector('[data-cf-note-input]');
      const txt = String(inp ? inp.value : uiState.noteDraft).trim();
      if (!txt) {
        setNotice('请输入 1–60 字的农场小记', true);
        render();
        return;
      }
      uiState.noteDraft = '';
      void runUiAction('note', { text: txt });
    }

    hostEl.addEventListener('change', (ev) => {
      const selEl = ev.target.closest?.('[data-cf-log-select]');
      if (selEl) {
        const logId = String(selEl.dataset.cfLogSelect || '');
        if (logId) {
          if (selEl.checked) uiState.selectedLogIds.add(logId);
          else uiState.selectedLogIds.delete(logId);
          render();
        }
      }
    });

    hostEl.addEventListener('input', (ev) => {
      if (ev.target.matches?.('[data-cf-rename-input]')) uiState.nameDraft = ev.target.value;
      else if (ev.target.matches?.('[data-cf-note-input]')) uiState.noteDraft = ev.target.value;
      else if (ev.target.matches?.('[data-cf-qq-input]')) uiState.qqDraft = ev.target.value;
    });

    hostEl.addEventListener('keydown', (ev) => {
      if (ev.target.matches?.('[data-cf-rename-input]')) {
        if (ev.key === 'Enter') { ev.preventDefault(); submitInlineRename(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); uiState.editingName = false; render(); }
      } else if (ev.target.matches?.('[data-cf-note-input]') && ev.key === 'Enter') {
        ev.preventDefault();
        submitInlineNote();
      } else if (ev.key === 'Escape' && uiState.openPanel) {
        uiState.openPanel = '';
        render();
      }
    });

    hostEl.addEventListener('click', (ev) => {
      if (ev.target?.dataset?.cfBackdrop === '1') {
        uiState.openPanel = '';
        render();
        return;
      }
      const tile = ev.target.closest?.('[data-cf-tile]');
      if (tile) {
        const k = tile.dataset.cfTile;
        if (uiState.transplantFrom) {
          const targetTile = uiState.data?.state?.tiles?.[k];
          if (targetTile?.unlocked && !targetTile.plant) {
            const from = uiState.transplantFrom;
            uiState.transplantFrom = '';
            uiState.selectedKey = k;
            void runUiAction('transplant', { from, to: k });
            return;
          }
          setNotice('请选择一个已开垦的空闲地块作为移栽目标', true);
          render();
          return;
        }
        uiState.selectedKey = k;
        render();
        return;
      }
      const shopOpenBtn = ev.target.closest?.('[data-cf-open-shop]');
      if (shopOpenBtn) {
        const tab = shopOpenBtn.dataset.cfOpenShop === 'sell' ? 'sell' : 'buy';
        if (uiState.openPanel === 'shop' && uiState.shopTab === tab) {
          uiState.openPanel = '';
        } else {
          uiState.openPanel = 'shop';
          uiState.shopTab = tab;
        }
        render();
        return;
      }
      const shopTabBtn = ev.target.closest?.('[data-cf-shop-tab]');
      if (shopTabBtn) {
        uiState.shopTab = shopTabBtn.dataset.cfShopTab === 'sell' ? 'sell' : 'buy';
        render();
        return;
      }
      const panelBtn = ev.target.closest?.('[data-cf-open-panel]');
      if (panelBtn) {
        const nextPanel = panelBtn.dataset.cfOpenPanel || '';
        uiState.openPanel = uiState.openPanel === nextPanel ? '' : nextPanel;
        if (uiState.openPanel === 'poster' && !uiState.posterUrl) void loadPoster();
        render();
        return;
      }
      const lfBtn = ev.target.closest?.('[data-cf-log-filter]');
      if (lfBtn) {
        uiState.logFilter = lfBtn.dataset.cfLogFilter || 'all';
        render();
        return;
      }
      const cmdBtn = ev.target.closest?.('[data-cf-cmd]');
      if (cmdBtn) {
        const cmd = cmdBtn.dataset.cfCmd;
        if (cmd === 'refresh') {
          window.__catFarmAssetsCache = null;
          void ensureAssets();
          void loadState(false);
        } else if (cmd === 'hot-reload') {
          void (async () => {
            setNotice('⚡ 正在重载扩展沙箱并刷新界面…');
            render();
            try { await api('/api/extensions/reload', 'POST', {}); } catch {}
            window.__catFarmAssetsCache = null;
            if (typeof window.__catMcpReloadInPlace === 'function') {
              await window.__catMcpReloadInPlace();
            } else {
              await ensureAssets();
              await loadState(false);
            }
          })();
        } else if (cmd === 'font-dec' || cmd === 'font-inc') {
          const nextSize = cmd === 'font-dec'
            ? Math.max(10, uiState.cropFontSize - 1)
            : Math.min(18, uiState.cropFontSize + 1);
          uiState.cropFontSize = nextSize;
          try { window.localStorage?.setItem('cf_crop_font_px', String(nextSize)); } catch {}
          render();
        } else if (cmd === 'save-patrol') {
          const times = hostEl.querySelector('[data-cf-patrol-times]')?.value || '';
          const cond = hostEl.querySelector('[data-cf-patrol-cond]')?.value || 'on_need';
          const rep = hostEl.querySelector('[data-cf-patrol-report]')?.value || 'photo_text';
          const water = Boolean(hostEl.querySelector('[data-cf-patrol-act="water"]')?.checked);
          const harvest = Boolean(hostEl.querySelector('[data-cf-patrol-act="harvest"]')?.checked);
          const compost = Boolean(hostEl.querySelector('[data-cf-patrol-act="compost"]')?.checked);
          void runUiAction('patrol_config', {
            patrolTimes: times,
            patrolCondition: cond,
            patrolReportMode: rep,
            patrolActions: { water, harvest, compost },
          });
        }
        else if (cmd === 'open-browser') {
          let targetUrl = hostEl.dataset.cfStandalone || '';
          void (async () => {
            if (!targetUrl) {
              try {
                const wr = await callExt('openWebUi');
                if (wr?.ok && wr?.result?.url) {
                  targetUrl = wr.result.url;
                  hostEl.dataset.cfStandalone = targetUrl;
                }
              } catch {}
            }
            if (!targetUrl) {
              setNotice('未获取到独立 Web UI 地址，请确认扩展已启用', true);
              render();
              return;
            }
            await openLocalLoopbackInBrowser(targetUrl, (msg, err) => {
              setNotice(msg, err);
              render();
            });
          })();
        }
        else if (cmd === 'close-panel') { uiState.openPanel = ''; render(); }
        else if (cmd === 'poster') void loadPoster();
        else if (cmd === 'cancel-transplant') { uiState.transplantFrom = ''; render(); }
        else if (cmd === 'start-transplant') { uiState.transplantFrom = cmdBtn.dataset.coord || ''; render(); }
        else if (cmd === 'rename') {
          uiState.editingName = true;
          uiState.nameDraft = uiState.data?.state?.farmName || '';
          render();
          const inp = hostEl.querySelector('[data-cf-rename-input]');
          if (inp) { inp.focus(); inp.select(); }
        } else if (cmd === 'rename-save') {
          submitInlineRename();
        } else if (cmd === 'rename-cancel') {
          uiState.editingName = false;
          render();
        } else if (cmd === 'note-submit') {
          submitInlineNote();
        } else if (cmd === 'mark-one-read') {
          const logId = String(cmdBtn.dataset.logId || '').trim();
          if (logId) {
            uiState.selectedLogIds.delete(logId);
            void runUiAction('mark_logs_read', { reader: 'owner', ids: [logId] });
          }
        } else if (cmd === 'mark-selected-read') {
          const ids = [...uiState.selectedLogIds].filter(Boolean);
          if (ids.length > 0) {
            uiState.selectedLogIds.clear();
            void runUiAction('mark_logs_read', { reader: 'owner', ids });
          }
        } else if (cmd === 'toggle-select-unread-logs') {
          const allLogs = Array.isArray(uiState.data?.logs) ? uiState.data.logs : [];
          const filter = uiState.logFilter || 'all';
          const filtered = filter === 'unread'
            ? allLogs.filter((item) => !item.readByOwner)
            : (filter === 'cat_unread'
              ? allLogs.filter((item) => !item.readByCat)
              : (filter === 'all' ? allLogs : allLogs.filter((item) => item.actor === filter)));
          const visIds = filtered.slice(0, 30).filter((it) => !it.readByOwner && it.id).map((it) => String(it.id));
          const allSel = visIds.length > 0 && visIds.every((id) => uiState.selectedLogIds.has(id));
          for (const id of visIds) {
            if (allSel) uiState.selectedLogIds.delete(id);
            else uiState.selectedLogIds.add(id);
          }
          render();
        } else if (cmd === 'send-qq') {
          const qqInp = hostEl.querySelector('[data-cf-qq-input]');
          const qq = String(qqInp ? qqInp.value : (uiState.qqDraft || uiState.data?.effectiveConfig?.ownerQqForWebPhoto || '')).trim();
          if (!/^\d+$/.test(qq)) {
            setNotice('请先填写接收海报的主人纯数字 QQ 号', true);
            render();
            return;
          }
          uiState.qqDraft = qq;
          void callExt('uiSendPhoto', { ownerQq: qq }).then((r) => {
            setNotice(r?.result?.message || r?.result?.error || r?.error || '操作完成', !(r?.ok && r?.result?.ok));
            render();
          });
        }
        return;
      }
      const actBtn = ev.target.closest?.('[data-cf-act]');
      if (actBtn && !actBtn.disabled) {
        const ds = actBtn.dataset;
        const p = {};
        if (ds.target !== undefined) p.target = ds.target;
        if (ds.coord !== undefined) p.coord = ds.coord;
        if (ds.crop !== undefined) p.crop = ds.crop;
        if (ds.pot !== undefined) p.pot = ds.pot;
        if (ds.mode !== undefined) p.mode = ds.mode;
        if (ds.amount !== undefined) p.amount = Number(ds.amount);
        if (ds.portions !== undefined) p.portions = Number(ds.portions);
        if (ds.facAct !== undefined) p.act = ds.facAct;
        if (ds.facility !== undefined) p.facility = ds.facility;
        if (ds.sub !== undefined) p.sub = ds.sub;
        if (ds.arg1 !== undefined) p.arg1 = ds.arg1;
        if (ds.arg2 !== undefined) p.arg2 = ds.arg2;
        if (ds.args !== undefined) p.args = ds.args.split(',');
        void runUiAction(ds.cfAct, p);
      }
    });

    void ensureAssets();
    await loadState(true);
  };
})();
