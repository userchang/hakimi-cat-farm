import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCatFarmExtension } from '../index.mjs';
import { createFarmStorage } from '../src/storage.mjs';
import { createFarmUiServer } from '../src/web/ui-server.mjs';

test('可互动 Web UI 服务：Token 鉴权、全量交互操作落盘与 PNG 海报输出', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-farm-ui-test-'));
  const storage = createFarmStorage({ dataDir: tmpDir });
  const ui = createFarmUiServer({
    storage,
    getConfig: () => ({ farmName: '互动 UI 小院', autoCareMode: 'off' }),
    nowFn: () => new Date('2026-12-16T11:20:00+08:00').getTime(),
  });

  try {
    const info = await ui.ensureStarted({ preferredPort: 0 });
    assert.equal(info.ok, true);
    assert.ok(info.port > 0);
    assert.ok(info.token.length >= 32);

    // 1. 无 Token 访问拒绝 401
    const unauth = await fetch(`${info.baseUrl}/api/state`);
    assert.equal(unauth.status, 401);

    const badToken = await fetch(`${info.baseUrl}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CatFarm-Token': 'wrong-token' },
      body: JSON.stringify({ type: 'note', text: '未授权' }),
    });
    assert.equal(badToken.status, 401);

    // 2. 正确 Token 打开交互 HTML 主页（含独立模式与内嵌模式）
    const pageResp = await fetch(info.url);
    assert.equal(pageResp.status, 200);
    assert.match(pageResp.headers.get('content-security-policy') || '', /frame-ancestors 'self'/);
    const html = await pageResp.text();
    assert.match(html, /iso-stage-card/);
    assert.match(html, /X-CatFarm-Token/);

    assert.ok(info.embedUrl.endsWith('&embed=1'));
    const embedResp = await fetch(info.embedUrl);
    assert.equal(embedResp.status, 200);
    const embedHtml = await embedResp.text();
    assert.match(embedHtml, /<body class="embedded">/);
    for (const match of embedHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      // 校验内嵌脚本 0 语法错误
      assert.doesNotThrow(() => new Function(match[1]));
    }

    // 3. GET /api/state
    const stResp = await fetch(`${info.baseUrl}/api/state`, {
      headers: { 'X-CatFarm-Token': info.token },
    });
    assert.equal(stResp.status, 200);
    const stJson = await stResp.json();
    assert.equal(stJson.ok, true);
    assert.equal(stJson.unlockedCount, 4);
    assert.equal(stJson.state.farmName, '互动 UI 小院');

    // 4. POST /api/action 连续交互并校验落盘
    const act = async (body) => {
      const r = await fetch(`${info.baseUrl}/api/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CatFarm-Token': info.token },
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 200);
      return r.json();
    };

    const rRename = await act({ type: 'rename', name: '云端小橘园' });
    assert.equal(rRename.ok, true);
    assert.equal(rRename.statePayload.state.farmName, '云端小橘园');

    const rUnlock = await act({ type: 'unlock', coord: '1,3' });
    assert.equal(rUnlock.ok, true);
    assert.equal(rUnlock.statePayload.unlockedCount, 5);

    const rPlant = await act({ type: 'plant', crop: 'strawberry', coord: '1,3' });
    assert.equal(rPlant.ok, true);
    assert.equal(rPlant.statePayload.state.tiles['1,3'].plant.cropId, 'strawberry');

    const rAuto = await act({ type: 'autocare', mode: 'ai-patrol' });
    assert.equal(rAuto.ok, true);
    assert.equal(rAuto.statePayload.effectiveConfig.autoCareMode, 'ai-patrol');

    // 5. 校验磁盘存档与 UI 状态完全一致（与 QQ 私聊共享同一 owner.json）
    const disk = storage.loadOwnerFarm();
    assert.equal(disk.state.farmName, '云端小橘园');
    assert.equal(disk.state.tiles['1,3'].unlocked, true);
    assert.equal(disk.state.tiles['1,3'].plant.cropId, 'strawberry');
    assert.equal(disk.state.autoCare.modeOverride, 'ai-patrol');

    // 6. GET /api/poster.png 输出有效 PNG
    const pngResp = await fetch(`${info.baseUrl}/api/poster.png?token=${encodeURIComponent(info.token)}`);
    assert.equal(pngResp.status, 200);
    assert.equal(pngResp.headers.get('content-type'), 'image/png');
    const pngBuf = Buffer.from(await pngResp.arrayBuffer());
    assert.deepEqual(pngBuf.subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    // 7. 验证 index.mjs 的原生内嵌动作 (uiState / uiAction / uiPoster)
    const ext = createCatFarmExtension({ storageDir: tmpDir });
    const stAction = await ext.actions.uiAction.run({ config: { farmName: '测试' }, payload: { type: 'note', text: '测试留言' } });
    assert.equal(stAction.ok, true);
    assert.ok(Array.isArray(stAction.statePayload.logs));
    assert.ok(stAction.statePayload.logs.some((it) => it.action === 'note' && String(it.summary || '').includes('测试留言')));
    assert.ok(stAction.statePayload.systemMood && stAction.statePayload.systemMood.mood && typeof stAction.statePayload.systemMood.mood.label === 'string');

    const stRead = await ext.actions.uiState.run({ config: { farmName: '测试' } });
    assert.equal(stRead.ok, true);
    assert.equal(stRead.state.farmName, '云端小橘园');
    assert.ok(stRead.systemMood && typeof stRead.systemMood.qualityMult === 'number');

    const logSummaryAct = await ext.actions.catLogSummary.run({ config: { farmName: '测试' } });
    assert.equal(logSummaryAct.ok, true);
    assert.ok(Array.isArray(logSummaryAct.ownerRecentActions));
    assert.ok(logSummaryAct.ownerRecentActions.some((line) => line.includes('测试留言')));

    const posterAct = await ext.actions.uiPoster.run({ config: {} });
    assert.equal(posterAct.ok, true);
    assert.match(posterAct.dataUrl, /^data:image\/png;base64,/);

    // 8. 验证 v1.1.0 通用扩展沙箱面板 uiPanelHtml 与 setupGuide.panelAction
    const panelRes = await ext.actions.uiPanelHtml.run({ config: { farmName: '测试', webUiPort: 0 } });
    assert.equal(panelRes.ok, true);
    assert.match(panelRes.html, /hakimi-ext-action/);
    assert.match(panelRes.html, /postMessage/);
    assert.match(panelRes.html, /data-log-date-preset/);
    assert.match(panelRes.html, /logDateSelect/);
    assert.match(panelRes.html, /logDateInput/);
    assert.match(panelRes.html, /data-log-page/);
    assert.match(panelRes.html, /logPageSizeSelect/);
    assert.match(panelRes.html, /cf-log-card/);
    assert.match(panelRes.html, /cf-log-day-hdr/);
    const scriptMatches = [...panelRes.html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    assert.ok(scriptMatches.length >= 2);
    for (const m of scriptMatches) {
      assert.doesNotThrow(() => new Function(m[1]));
    }
    const guide = await ext.setupGuide({ config: { farmName: '测试', webUiPort: 0 } });
    assert.equal(guide.panelAction, 'uiPanelHtml');
    assert.equal(guide.panelHeight, 760);
    assert.match(guide.panelTitle, /互动花园工作台/);
  } finally {
    await ui.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
