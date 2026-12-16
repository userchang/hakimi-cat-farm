/**
 * 幂等检查/恢复 AGY哈基米控制台对猫猫农场的完整支持
 * 用法：npm run enable:embed
 * （当 agy-hakimipara 本体在线更新覆盖后，运行此脚本即可一键无损恢复 2.5D 农场工作台、独立浏览器直开、心情与角色卡实况联动）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const pluginRoot = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'agy-hakimipara');
if (!fs.existsSync(pluginRoot)) {
  console.error(`❌ 未找到 AGY哈基米控制台插件目录：${pluginRoot}`);
  process.exit(1);
}

const widgetFilePath = path.join(__dirname, 'cat-farm-console-widget.js');
if (!fs.existsSync(widgetFilePath)) {
  console.error(`❌ 未找到原生工作台源码：${widgetFilePath}`);
  process.exit(1);
}
const CAT_FARM_WIDGET_SRC = fs.readFileSync(widgetFilePath, 'utf8').trim();

function patchFile(relPath, isReadyFnOrMarker, applyFn) {
  const full = path.join(pluginRoot, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`目标文件不存在：${full}`);
  }
  const src = fs.readFileSync(full, 'utf8');
  const alreadyReady = typeof isReadyFnOrMarker === 'function'
    ? Boolean(isReadyFnOrMarker(src))
    : src.includes(isReadyFnOrMarker);
  if (alreadyReady) {
    console.log(`✅ [已就绪] ${relPath}`);
    return false;
  }
  const next = applyFn(src);
  if (next === src) {
    throw new Error(`无法定位补丁锚点：${relPath}`);
  }
  fs.writeFileSync(full, next, 'utf8');
  console.log(`🔧 [已注入] ${relPath}`);
  return true;
}

// 1. src/extensions/loader-helpers.js: 支持 embedUrl / embedTitle / embedHeight
patchFile('src/extensions/loader-helpers.js', 'sanitizeLoopbackHttpUrl', (src) => {
  let out = src.replace(
    /export function sanitizeHttpUrl\(rawUrl\) \{\r?\n[\s\S]*?\r?\n\}/,
    (m) => `${m}\n\nexport function sanitizeLoopbackHttpUrl(rawUrl) {\n  const s = String(rawUrl || '').trim().slice(0, 500);\n  if (!s) return '';\n  try {\n    const u = new URL(s);\n    if (u.protocol !== 'http:') return '';\n    const h = u.hostname.toLowerCase();\n    if (h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]') return u.toString();\n  } catch {}\n  return '';\n}`,
  );
  out = out.replace(
    /(return \{\s*\r?\n\s*title: String\(rawGuide\.title \|\| '环境初始化与使用引导'\)\.trim\(\)\.slice\(0, 120\),\s*\r?\n\s*summary: String\(rawGuide\.summary \|\| ''\)\.trim\(\)\.slice\(0, 500\),\s*\r?\n\s*notice: String\(rawGuide\.notice \|\| ''\)\.trim\(\)\.slice\(0, 600\),)/,
    `const embedUrl = sanitizeLoopbackHttpUrl(rawGuide.embedUrl);\n  const embedTitle = String(rawGuide.embedTitle || '').trim().slice(0, 80);\n  const rawEmbedH = Number(rawGuide.embedHeight);\n  const embedHeight = Number.isFinite(rawEmbedH) ? Math.max(420, Math.min(1200, Math.round(rawEmbedH))) : 760;\n  $1\n    ...(embedUrl ? { embedUrl, embedTitle, embedHeight } : {}),`,
  );
  return out;
});

// 2. src/bridge/console-server-runtime.js: 放行本机回环 frame-src
patchFile('src/bridge/console-server-runtime.js', "frame-src 'self' http://127.0.0.1:* http://localhost:*;", (src) => {
  let out = src.replace(
    "connect-src 'self'; frame-ancestors 'self'",
    "connect-src 'self'; frame-src 'self' http://127.0.0.1:* http://localhost:*; frame-ancestors 'self'",
  );
  out = out.replace(
    "'Content-Security-Policy': \"default-src 'self' data: blob:; img-src 'self' data: blob: https: http:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'\",",
    "'Content-Security-Policy': \"default-src 'self' data: blob:; img-src 'self' data: blob: https: http:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src 'self' http://127.0.0.1:* http://localhost:*;\",",
  );
  return out;
});

// 3. sidecars/cat_studio/main.mjs: 放行本机回环 frame-src
patchFile('sidecars/cat_studio/main.mjs', "frame-src 'self' http://127.0.0.1:* http://localhost:*;", (src) => (
  src.replace(
    "connect-src 'self'; frame-ancestors 'self'",
    "connect-src 'self'; frame-src 'self' http://127.0.0.1:* http://localhost:*; frame-ancestors 'self'",
  )
));

// 4. src/routes/console-admin.js: 注入系统心情联动与 /api/open-browser 本机回环 URL 直开
patchFile(
  'src/routes/console-admin.js',
  (src) => src.includes('body?.dValence !== undefined || body?.dArousal !== undefined') && src.includes('resolveAllowedLocalOpenUrl'),
  (src) => {
    let out = src;
    if (!out.includes('body?.dValence !== undefined || body?.dArousal !== undefined')) {
      out = out.replace(
        "} else if (preset === 'annoyed') {\n        snap = cs.setMood({ valence: -35, arousal: 66, reason: '管理员调节：有点烦躁' });\n      } else {",
        "} else if (preset === 'annoyed') {\n        snap = cs.setMood({ valence: -35, arousal: 66, reason: '管理员调节：有点烦躁' });\n      } else if (body?.dValence !== undefined || body?.dArousal !== undefined) {\n        snap = cs.nudgeMood({\n          dValence: Number(body?.dValence) || 0,\n          dArousal: Number(body?.dArousal) || 0,\n          reason: String(body?.reason || '猫猫农场互动').slice(0, 80),\n          source: String(body?.source || 'cat-farm').slice(0, 24),\n        });\n      } else {",
      );
    }
    if (!out.includes('resolveAllowedLocalOpenUrl')) {
      out = out.replace(
        /    if \(req\.method === 'POST' && url\.pathname === '\/api\/open-browser'\) \{\r?\n      const targetUrl = ctx\.consoleToken\r?\n        \? `http:\/\/127\.0\.0\.1:\$\{ctx\.boundBridgePort\}\/\?token=\$\{encodeURIComponent\(ctx\.consoleToken\)\}`\r?\n        : `http:\/\/127\.0\.0\.1:\$\{ctx\.boundBridgePort\}\/`;/,
        `    function resolveAllowedLocalOpenUrl(raw) {\n      const txt = String(raw || '').trim();\n      if (!txt || txt.length > 512 || /[\\r\\n]/.test(txt)) return '';\n      try {\n        const parsed = new URL(txt);\n        const host = parsed.hostname.toLowerCase();\n        if (parsed.protocol !== 'http:') return '';\n        if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) return '';\n        return parsed.href;\n      } catch {\n        return '';\n      }\n    }\n\n    if (req.method === 'POST' && url.pathname === '/api/open-browser') {\n      const body = await readBody().catch(() => ({}));\n      const defaultUrl = ctx.consoleToken\n        ? \`http://127.0.0.1:\${ctx.boundBridgePort}/?token=\${encodeURIComponent(ctx.consoleToken)}\`\n        : \`http://127.0.0.1:\${ctx.boundBridgePort}/\`;\n      const targetUrl = resolveAllowedLocalOpenUrl(body?.url) || defaultUrl;`,
      );
    }
    return out;
  },
);

// 5. src/bridge/wake-prompt-and-scheduler.js: 仅当主人私聊提到农场或巡园唤醒时，注入精简聚合简报并标记已读
patchFile(
  'src/bridge/wake-prompt-and-scheduler.js',
  (src) => (
    src.includes('catFarmLine')
    && src.includes('buildCatFarmContextLine')
    && src.includes('isFarmTopicTurn')
    && src.includes('readByCat')
    && src.includes('/20格')
    && src.includes('+ effCatFarmLine')
  ),
  (src) => {
    let out = src;
    if (!out.includes("import path from 'node:path';")) {
      out = out.replace(
        "import fs from 'node:fs';",
        "import fs from 'node:fs';\nimport path from 'node:path';",
      );
    }
    const helperCode = `    function buildCatFarmContextLine(turnText = '', wakeReason = '') {
      try {
        if (!STATE_DIR) return '';
        const candidates = [
          path.join(STATE_DIR, 'plugin-sandbox-home', 'cat-farm', 'owner.json'),
          path.join(path.dirname(STATE_DIR), 'extensions', 'cat-farm', 'data', 'owner.json'),
        ];
        const savePath = candidates.find((p) => fs.existsSync(p));
        if (!savePath) return '';
        const parsed = JSON.parse(fs.readFileSync(savePath, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || !parsed.tiles) return '';

        const farmName = String(parsed.farmName || '猫猫农场').trim();
        const isPatrolWake = String(wakeReason || '').startsWith('cat-farm:');
        const qText = String(turnText || '').trim();
        const farmKwRe = /(?:农场|菜园|花园|菜地|种菜|种花|浇水|施肥|播种|收获|摘菜|开垦|猫草|猫薄荷|木天蓼|草莓|番茄|西瓜|甜瓜|向日葵|薰衣草|雏菊|苔藓|罗勒|星空铃兰|果篮|花盆|堆肥|滴灌|巡园|作物)/;
        const isFarmTopicTurn = isPatrolWake || farmKwRe.test(qText) || (farmName.length >= 2 && qText.includes(farmName));
        if (!isFarmTopicTurn) return '';

        const tileList = Object.values(parsed.tiles || {});
        const unlocked = tileList.filter((t) => t?.unlocked).length;
        const planted = tileList.filter((t) => t?.unlocked && t?.plant);
        const ready = planted.filter((t) => Number(t.plant?.harvestReadyRounds) > 0).length;
        const dry = tileList.filter((t) => t?.unlocked && Number(t.moisture) < 35).length;

        const logs = Array.isArray(parsed.logs) ? parsed.logs : [];
        const unread = logs.filter((l) => l && !l.readByCat);
        let unreadBrief = '';
        if (unread.length > 0) {
          const stripEmo = (s) => String(s || '').replace(/^[^\\u4e00-\\u9fa5A-Za-z0-9]+/, '').trim();
          const ownerCounts = new Map();
          const ownerNotes = [];
          const farmCounts = new Map();
          for (const l of unread) {
            const rawTag = String(l.actionTag || l.action || '动态');
            const lbl = stripEmo(rawTag) || '动态';
            if (l.actor === 'owner') {
              if (l.action === 'note' || lbl.includes('留言')) {
                const m = /「([^」]+)」/.exec(String(l.summary || ''));
                const qt = (m ? m[1] : String(l.summary || '')).trim().slice(0, 32);
                if (qt) ownerNotes.push(qt);
              } else {
                ownerCounts.set(lbl, (ownerCounts.get(lbl) || 0) + 1);
              }
            } else if (l.actor === 'farm') {
              farmCounts.set(lbl, (farmCounts.get(lbl) || 0) + 1);
            }
            l.readByCat = true;
          }
          const fmtMap = (mp) => [...mp.entries()].map(([k, v]) => (v > 1 ? \`\${k}×\${v}\` : k)).join('、');
          const segs = [];
          const oAct = fmtMap(ownerCounts);
          if (oAct) segs.push(\`主人刚刚\${oAct}\`);
          if (ownerNotes.length) segs.push(\`主人留言「\${ownerNotes.slice(-2).join('；')}」\`);
          const fAct = fmtMap(farmCounts);
          if (fAct) segs.push(\`菜园\${fAct}\`);
          unreadBrief = segs.length ? \`；新动态总结：\${segs.join('，')}\` : '';
          try {
            const tmp = \`\${savePath}.\${process.pid}.catread.tmp\`;
            fs.writeFileSync(tmp, JSON.stringify(parsed, null, 2), 'utf8');
            fs.renameSync(tmp, savePath);
          } catch {}
        }

        return \`【猫猫农场简报（仅因主人聊到农场或巡园唤醒而注入，请结合人设自然总结提及，勿机械念流水账）】「\${farmName}」Lv.\${parsed.level || 1}（已开垦\${unlocked}/20格，在种\${planted.length}株，待收\${ready}处，偏干\${dry}格，猫币\${parsed.coins || 0}）\${unreadBrief}\n\n\`;
      } catch {
        return '';
      }
    }
`;
    const turnExpr = `[...(Array.isArray(st?.unread) ? st.unread.map((m) => m?.text || m?.plain || '') : []), contextQuery || ''].join(' ')`;
    if (out.includes('function buildCatFarmContextLine')) {
      out = out.replace(
        /    function buildCatFarmContextLine[\s\S]*?(?=\r?\n\s*const catFarmLine =)/,
        helperCode,
      );
      out = out.replace(
        /const catFarmLine = isOwnerPrivTurn \? buildCatFarmContextLine\([^)]*\) : '';/,
        `const catFarmLine = isOwnerPrivTurn ? buildCatFarmContextLine(${turnExpr}, reason) : '';`,
      );
    } else {
      out = out.replace(
        /    const companionLine = companionText \? `\$\{companionText\}\\n\\n` : '';/,
        `    const companionLine = companionText ? \`\${companionText}\\n\\n\` : '';\n\n${helperCode}    const catFarmLine = isOwnerPrivTurn ? buildCatFarmContextLine(${turnExpr}, reason) : '';`,
      );
    }
    if (!out.includes('+ effCatFarmLine')) {
      out = out.replace(
        'const effCompanionLine = ambientSkipped ? \'\' : companionLine;',
        'const effCompanionLine = ambientSkipped ? \'\' : companionLine;\n    const effCatFarmLine = isOwnerPrivTurn ? catFarmLine : \'\';',
      );
      out = out.replace(
        'effCompanionLine + effWakeLine',
        'effCompanionLine + effCatFarmLine + effWakeLine',
      );
    }
    return out;
  },
);

// 6. public/views/market.js: 注入/升级 2.5D 手绘贴图原生工作台 + 4分组顶部滑块联动修复 + 独立窗口直开
patchFile(
  'public/views/market.js',
  (src) => (
    src.includes(CAT_FARM_WIDGET_SRC)
    && src.includes('id="catFarmPageTabs"')
    && src.includes('activateCatFarmTab')
    && src.includes('mountLiquidSegmented(cfTabsEl')
    && !src.includes('data-ext-embed-frame')
    && !/if \(!ext\.enabled \|\| ext\.loadFailed\) \{\r?\n\s*let embedHtml/.test(src)
    && /\r?\n  let embedHtml = '';\r?\n  if \(includeEmbed\) \{/.test(src)
  ),
  (src) => {
    let out = src;

    // (a) 清理之前旧脚本残余的 iframe data-ext-embed-frame 补丁与错位的 embedHtml 块
    out = out.replace(
      /\r?\n    \$\{\(\(\) => \{\r?\n    if \(!guide\.embedUrl\) return '';[\s\S]*?data-ext-embed-frame[\s\S]*?\}\)\(\)\}/,
      '',
    );
    out = out.replace(
      /\r?\n  rootEl\.querySelectorAll\('\[data-ext-embed-refresh\]'\)[\s\S]*?f\.style\.height = `[\s\S]*?\}\)\);/,
      '',
    );
    out = out.replace(
      /(if \(!ext\.enabled \|\| ext\.loadFailed\) \{)\r?\n\s*let embedHtml = '';[\s\S]*?\r?\n\r?\n  return `<div class="ext-guide-card">\r?\n(\s*\$\{renderMarketEmptyState)/,
      '$1\n  return `<div class="ext-guide-card">\n$2',
    );

    // (b) renderSetupGuideHtml 增加 includeEmbed 参数与原生工作台宿主槽位（精准定位最终 return，避免误命中 !ext.enabled 早退分支）
    if (!out.includes('function renderSetupGuideHtml(ext, state, { includeEmbed = true } = {})')) {
      out = out.replace(
        'function renderSetupGuideHtml(ext, state) {',
        'function renderSetupGuideHtml(ext, state, { includeEmbed = true } = {}) {',
      );
    }
    if (!/\r?\n  let embedHtml = '';\r?\n  if \(includeEmbed\) \{/.test(out)) {
      const embedBuilderBlock = `  let embedHtml = '';
  if (includeEmbed) {
    const hasNativeActions = Array.isArray(ext.actions)
      && ext.actions.some((a) => a && a.id === 'uiState')
      && ext.actions.some((a) => a && a.id === 'uiAction');
    let standaloneUrl = '';
    if (guide.embedUrl) {
      try {
        const eu = new URL(guide.embedUrl);
        const eh = eu.hostname.toLowerCase();
        if (eu.protocol === 'http:' && (eh === '127.0.0.1' || eh === 'localhost' || eh === '::1' || eh === '[::1]')) {
          eu.searchParams.delete('embed');
          standaloneUrl = eu.toString();
        }
      } catch {}
    }
    if (hasNativeActions || standaloneUrl) {
      embedHtml = \`<div class="ext-subpanel u-mt-8" style="padding:14px" data-cf-native-host="\${id}" data-cf-title="\${esc(guide.embedTitle || '🐾 猫猫农场 · 可互动工作台')}" data-cf-standalone="\${esc(standaloneUrl)}">
      <div class="meta">🐾 正在加载可互动猫猫农场工作台…</div>
    </div>\`;
    }
  }`;
      out = out.replace(
        /(\r?\n  return `<div class="ext-guide-card">\r?\n    <div class="ext-subpanel-head">)/,
        `\n${embedBuilderBlock}\n$1`,
      );
      if (!out.includes('${embedHtml}')) {
        out = out.replace(
          '    ${checksHtml ? `<div class="ext-guide-checks">${checksHtml}</div>` : \'\'}',
          '    ${embedHtml}\n    ${checksHtml ? `<div class="ext-guide-checks">${checksHtml}</div>` : \'\'}',
        );
      }
    }

    // (c) fetchExtensionSetupGuide 对 cat-farm 不重复嵌工作台，同步 cfStandalone
    if (!out.includes('const isCatFarm = clean === \'cat-farm\';')) {
      out = out.replace(
        `  if (slot && ext) {\n    slot.innerHTML = renderSetupGuideHtml(ext, extGuideCache.get(clean));\n    bindSetupGuideEvents(slot);\n  }`,
        `  if (slot && ext) {\n    const isCatFarm = clean === 'cat-farm';\n    slot.innerHTML = renderSetupGuideHtml(ext, extGuideCache.get(clean), { includeEmbed: !isCatFarm });\n    bindSetupGuideEvents(slot);\n    if (isCatFarm) {\n      const cfHost = document.querySelector('#extCapsulePage [data-cf-native-host="cat-farm"]');\n      const rawUrl = extGuideCache.get(clean)?.guide?.embedUrl || '';\n      if (cfHost && rawUrl) {\n        try {\n          const eu = new URL(rawUrl);\n          eu.searchParams.delete('embed');\n          cfHost.dataset.cfStandalone = eu.toString();\n        } catch {}\n      }\n    }\n  }`,
      );
    }

    // (d) bindSetupGuideEvents 挂载 [data-cf-native-host] 并拦截本机回环链接走 openLocalLoopbackInBrowser
    if (!out.includes('rootEl.querySelectorAll(\'[data-cf-native-host]\')')) {
      out = out.replace(
        'function bindSetupGuideEvents(rootEl) {\n  if (!rootEl) return;',
        `function bindSetupGuideEvents(rootEl) {\n  if (!rootEl) return;\n  rootEl.querySelectorAll('[data-cf-native-host]').forEach((hostEl) => {\n    if (typeof window.__mountCatFarmNativeWidget === 'function') {\n      void window.__mountCatFarmNativeWidget(hostEl);\n    }\n  });\n  rootEl.querySelectorAll('a.ext-guide-extlink[href], .ext-guide-links a[href]').forEach((a) => {\n    const rawHref = String(a.getAttribute('href') || '').trim();\n    if (/^http:\\/\\/(?:127\\.0\\.0\\.1|localhost|\\[::1\\]|::1)(?::\\d+)?\\//i.test(rawHref)) {\n      a.addEventListener('click', (ev) => {\n        ev.preventDefault();\n        void openLocalLoopbackInBrowser(rawHref);\n      });\n    }\n  });`,
      );
    }

    // (e) renderExtensionCapsulePage 为 cat-farm 渲染 4 分组子选项卡与独立农场主画布
    if (!out.includes('id="catFarmPageTabs"')) {
      out = out.replace(
        '  const guideState = ext.hasSetupGuide ? extGuideCache.get(ext.id) : null;\n  const guideHtml = ext.hasSetupGuide\n    ? `<div data-ext-guide-slot="${id}">${renderSetupGuideHtml(ext, guideState || { loading: ext.enabled && !ext.loadFailed })}</div>`\n    : \'\';\n\n  const bodyControls = ext.loadFailed\n    ? `<div class="lg-callout-banner is-warn u-mt-8">加载错误：${esc(ext.lastError || \'未知错误\')}</div>`\n    : (ext.enabled\n        ? `<div class="ext-capsule-sections">\n            ${guideHtml}\n            ${buildExtensionSettingsHtml(ext, { idPrefix: \'ext_cap_cfg_\' })}\n            ${buildExtensionActionsHtml(ext)}\n            ${buildExtensionCommandHtml(ext)}\n            <div class="meta" data-ext-debug-out="${id}" style="white-space:pre-wrap;word-break:break-word"></div>\n          </div>`\n        : `<div class="u-mt-10">${renderMarketEmptyState({ icon: \'sparkle\', title: \'当前扩展处于停用状态\', hint: \'点击右上角「启用」按钮即可热加载并恢复功能\', compact: true })}</div>`);',
        `  const isCatFarm = ext.id === 'cat-farm';
  const guideState = ext.hasSetupGuide ? extGuideCache.get(ext.id) : null;
  const guideHtml = ext.hasSetupGuide
    ? \`<div data-ext-guide-slot="\${id}">\${renderSetupGuideHtml(ext, guideState || { loading: ext.enabled && !ext.loadFailed }, { includeEmbed: !isCatFarm })}</div>\`
    : '';

  let catFarmStandalone = '';
  if (isCatFarm && guideState?.guide?.embedUrl) {
    try {
      const eu = new URL(guideState.guide.embedUrl);
      eu.searchParams.delete('embed');
      catFarmStandalone = eu.toString();
    } catch {}
  }

  const bodyControls = ext.loadFailed
    ? \`<div class="lg-callout-banner is-warn u-mt-8">加载错误：\${esc(ext.lastError || '未知错误')}</div>\`
    : (ext.enabled
        ? (isCatFarm
            ? \`<div class="ext-capsule-sections">
                <div class="v2-main-tabs" id="catFarmPageTabs" role="tablist" aria-label="猫猫农场功能分组">
                  <button type="button" class="v2-main-tab is-active" role="tab" aria-selected="true" data-cf-page-tab="farm"><svg class="lg-sf-ico" viewBox="0 0 24 24" aria-hidden="true" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22v-9"/><path d="M12 13C12 8 16 5 21 5c0 5-3 9-9 8Z"/><path d="M12 15C12 10.5 8.5 8 4 8c0 4.5 2.5 8 8 7Z"/></svg>农场主页</button>
                  <button type="button" class="v2-main-tab" role="tab" aria-selected="false" data-cf-page-tab="settings"><svg class="lg-sf-ico" viewBox="0 0 24 24" aria-hidden="true" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.09a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>插件设置</button>
                  <button type="button" class="v2-main-tab" role="tab" aria-selected="false" data-cf-page-tab="guide"><svg class="lg-sf-ico" viewBox="0 0 24 24" aria-hidden="true" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>引导与检测</button>
                  <button type="button" class="v2-main-tab" role="tab" aria-selected="false" data-cf-page-tab="debug"><svg class="lg-sf-ico" viewBox="0 0 24 24" aria-hidden="true" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v5.4L5.3 16.7A2.4 2.4 0 0 0 7.4 20h9.2a2.4 2.4 0 0 0 2.1-3.3L14 8.4V3"/></svg>动作与调试</button>
                </div>
                <div class="cf-page-pane" data-cf-page-pane="farm">
                  <div class="ext-subpanel" style="padding:14px" data-cf-native-host="\${id}" data-cf-title="🐾 猫猫农场 · 可互动工作台" data-cf-standalone="\${esc(catFarmStandalone)}">
                    <div class="meta">🐾 正在加载可互动猫猫农场工作台…</div>
                  </div>
                </div>
                <div class="cf-page-pane" data-cf-page-pane="settings" style="display:none">\${buildExtensionSettingsHtml(ext, { idPrefix: 'ext_cap_cfg_' })}</div>
                <div class="cf-page-pane" data-cf-page-pane="guide" style="display:none">\${guideHtml}</div>
                <div class="cf-page-pane" data-cf-page-pane="debug" style="display:none">
                  \${buildExtensionActionsHtml(ext)}
                  \${buildExtensionCommandHtml(ext)}
                  <div class="meta" data-ext-debug-out="\${id}" style="white-space:pre-wrap;word-break:break-word"></div>
                </div>
              </div>\`
            : \`<div class="ext-capsule-sections">
                \${guideHtml}
                \${buildExtensionSettingsHtml(ext, { idPrefix: 'ext_cap_cfg_' })}
                \${buildExtensionActionsHtml(ext)}
                \${buildExtensionCommandHtml(ext)}
                <div class="meta" data-ext-debug-out="\${id}" style="white-space:pre-wrap;word-break:break-word"></div>
              </div>\`)
        : \`<div class="u-mt-10">\${renderMarketEmptyState({ icon: 'sparkle', title: '当前扩展处于停用状态', hint: '点击右上角「启用」按钮即可热加载并恢复功能', compact: true })}</div>\`);`,
      );
    }

    // (f) 绑定 #catFarmPageTabs 选项卡切换与 mountLiquidSegmented 蓝色液态边框跟随滑动
    const tabBindingBlock = `
  const cfTabsEl = pageEl.querySelector('#catFarmPageTabs');
  if (cfTabsEl) {
    const activateCatFarmTab = (nextTab, { animate = true } = {}) => {
      const cleanTab = String(nextTab || 'farm');
      cfTabsEl.querySelectorAll('[data-cf-page-tab]').forEach((b) => {
        const active = b.dataset.cfPageTab === cleanTab;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      pageEl.querySelectorAll('[data-cf-page-pane]').forEach((p) => {
        p.style.display = p.dataset.cfPagePane === cleanTab ? '' : 'none';
      });
      if (cfTabsEl.__lgSeg && typeof cfTabsEl.__lgSeg.sync === 'function') {
        cfTabsEl.__lgSeg.sync({ immediate: !animate });
      }
      if (cleanTab === 'farm') {
        const cfHost = pageEl.querySelector('[data-cf-native-host]');
        if (cfHost && typeof window.__mountCatFarmNativeWidget === 'function') {
          void window.__mountCatFarmNativeWidget(cfHost);
        }
      }
    };
    if (typeof window.mountLiquidSegmented === 'function' && !cfTabsEl.__lgSeg) {
      window.mountLiquidSegmented(cfTabsEl, {
        itemSelector: '.v2-main-tab',
        activeClass: 'is-active',
        onPick: (btn) => activateCatFarmTab(btn?.dataset?.cfPageTab || 'farm', { animate: true }),
      });
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => cfTabsEl.__lgSeg?.sync?.({ immediate: true }));
      }
    }
    cfTabsEl.querySelectorAll('[data-cf-page-tab]').forEach((btn) => {
      btn.addEventListener('click', () => activateCatFarmTab(btn.dataset.cfPageTab || 'farm', { animate: true }));
    });
  }
  pageEl.querySelectorAll('[data-cf-native-host]').forEach((hostEl) => {
    if (typeof window.__mountCatFarmNativeWidget === 'function') {
      void window.__mountCatFarmNativeWidget(hostEl);
    }
  });`;

    if (!out.includes('activateCatFarmTab')) {
      // 如果旧版已有仅绑定 querySelectorAll('[data-cf-page-tab]') 的片段则先替换，否则插在 bindExtensionDetailControls 之前
      const oldTabBindRe = /\r?\n  const cfTabsEl = pageEl\.querySelector\('#catFarmPageTabs'\);[\s\S]*?(?=\r?\n  bindExtensionDetailControls\()/;
      if (oldTabBindRe.test(out)) {
        out = out.replace(oldTabBindRe, tabBindingBlock);
      } else {
        out = out.replace(
          '  bindExtensionDetailControls(pageEl, {',
          `${tabBindingBlock}\n  bindExtensionDetailControls(pageEl, {`,
        );
      }
    }

    // (g) 写入/更新文末原生工作台 IIFE（支持从历史版本升级到 V8 提示层叠精修版）
    const v8Idx = out.indexOf('/* CAT_FARM_NATIVE_WIDGET_V8_TIP */');
    const v7Idx = out.indexOf('/* CAT_FARM_NATIVE_WIDGET_V7_FONT */');
    const v6Idx = out.indexOf('/* CAT_FARM_NATIVE_WIDGET_V6_POLISH */');
    const v5Idx = out.indexOf('/* CAT_FARM_NATIVE_WIDGET_V5_PATROL */');
    const v4Idx = out.indexOf('/* CAT_FARM_NATIVE_WIDGET_V4_OUTDOOR */');
    const v3Idx = out.indexOf('/* CAT_FARM_NATIVE_WIDGET_V3_ZEN */');
    const v2Idx = out.indexOf('/* CAT_FARM_NATIVE_WIDGET_V2 */');
    const legacyIdx = out.indexOf('(function registerCatFarmNativeWidget(');
    const cutIdx = v8Idx >= 0 ? v8Idx : (v7Idx >= 0 ? v7Idx : (v6Idx >= 0 ? v6Idx : (v5Idx >= 0 ? v5Idx : (v4Idx >= 0 ? v4Idx : (v3Idx >= 0 ? v3Idx : (v2Idx >= 0 ? v2Idx : legacyIdx))))));
    if (cutIdx >= 0) {
      out = `${out.slice(0, cutIdx).trimEnd()}\n\n${CAT_FARM_WIDGET_SRC}\n`;
    } else {
      out = `${out.trimEnd()}\n\n${CAT_FARM_WIDGET_SRC}\n`;
    }

    return out;
  },
);

// 7. src/bridge.js: 定时/条件猫猫巡园调度与结果汇报（< 25行，严守 2000 行红线）
patchFile(
  'src/bridge.js',
  (src) => src.includes('catFarmPatrolTimer'),
  (src) => src.replace(
    '  scheduleReminderWatch();',
    `  scheduleReminderWatch();
  let catFarmPatrolBusy = false;
  const catFarmPatrolTimer = setInterval(() => {
    if (catFarmPatrolBusy || !extensionManager || !cfg?.ownerQQ) return;
    const cfExt = extensionManager.list?.()?.find((e) => e?.id === 'cat-farm' && e.enabled && !e.loadFailed);
    if (!cfExt) return;
    catFarmPatrolBusy = true;
    void extensionManager.runAction('cat-farm', 'runScheduledPatrol', { ownerQq: String(cfg.ownerQQ) })
      .then(async (actRes) => {
        const r = actRes?.result;
        if (!r?.didReport) return;
        const ownerKey = \`qq:private:\${cfg.ownerQQ}\`;
        if (!r.photoSent && r.reportText) await sendToQQ(ownerKey, r.reportText);
        if (r.patrolReportMode === 'persona_wake') scheduleWakeV2(ownerKey, 'cat-farm:patrol-report');
      })
      .catch(() => {})
      .finally(() => { catFarmPatrolBusy = false; });
  }, 30_000);
  catFarmPatrolTimer.unref?.();`,
  ),
);

console.log('🎉 控制台完整支持已检查并恢复完成（若注入了新改动，请按 Ctrl+R 刷新或重启控制台生效）。');
