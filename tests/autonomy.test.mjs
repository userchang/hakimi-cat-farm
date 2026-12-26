import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCatFarmExtension } from '../index.mjs';
import { parseAiFarmDirectives } from '../src/commands/natural-language.mjs';
import { plantCrop } from '../src/engine/actions.mjs';
import { createFarmStorage } from '../src/storage.mjs';

test('onTick 纯文本降级返回 recordToHistory: true 与 historySummary 并记录 lastPatrolSummary', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-autonomy-tick-'));
  try {
    const morning = new Date('2026-12-25T09:00:30+08:00').getTime();
    const ext = createCatFarmExtension({ storageDir: tmpDir, nowFn: () => morning });
    const cfg = {
      farmName: '记忆测试花园',
      autoCareMode: 'ai-patrol',
      patrolTimes: '09:00',
      patrolCondition: 'on_need',
      patrolActions: 'water,harvest',
    };

    const storage = createFarmStorage({ dataDir: tmpDir });
    const { state } = storage.loadOwnerFarm({ farmNameFallback: cfg.farmName, nowMs: morning });
    plantCrop(state, 'strawberry', '1,1', morning);
    state.tiles['1,1'].moisture = 15;
    state.tiles['1,1'].plant.harvestReadyRounds = 1;
    storage.saveOwnerFarm(state);

    const tickRes = await ext.hooks.onTick({ nowMs: morning, config: cfg });
    assert.equal(tickRes.deliveries.length, 1);
    const d = tickRes.deliveries[0];
    assert.equal(d.target, 'owner_private');
    assert.equal(d.recordToHistory, true);
    assert.equal(typeof d.historySummary, 'string');
    assert.ok(d.historySummary.length > 0 && d.historySummary.length <= 200);
    assert.match(d.historySummary, /记忆测试花园/);
    assert.match(d.historySummary, /浇了水|收进了果篮/);
    assert.doesNotMatch(d.text, /→|1,1:|×\d|\/农场/);
    assert.doesNotMatch(d.historySummary, /→|1,1:|×\d|\/农场/);

    const after = storage.loadOwnerFarm({ farmNameFallback: cfg.farmName, nowMs: morning }).state;
    assert.equal(after.autoCare.lastPatrolAt, morning);
    assert.match(after.autoCare.lastPatrolSummary, /浇了水|收进了果篮/);

    // 常规聊农场 onBeforeWake 在 24h 内会带出近巡摘要且不超过 420 字符
    const wakeRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      isOwnerSession: true,
      recentUserText: '农场今天怎么样啦',
      config: cfg,
    });
    assert.equal(typeof wakeRes.extraPrompt, 'string');
    assert.ok(wakeRes.extraPrompt.length <= 420, `extraPrompt 超长: ${wakeRes.extraPrompt.length}`);
    assert.match(wakeRes.extraPrompt, /近巡:/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('onBeforeWake 挂靠 proactiveCheck 自主逛园：有机会注入、无事静默、3h冷却与硬隔离', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-autonomy-wake-'));
  let nowMs = new Date('2026-12-25T10:00:00+08:00').getTime();
  try {
    const ext = createCatFarmExtension({ storageDir: tmpDir, nowFn: () => nowMs });
    const cfg = {
      farmName: '基米自主花园',
      aiAutonomyMode: 'full',
      aiProactiveCooldownHours: 3,
      aiReserveCoins: 0,
    };

    // 1. 群聊 / 微信 / 非主人私聊绝不注入
    for (const bad of [
      { sessionKey: 'qq:group:111', isOwnerSession: false },
      { sessionKey: 'wechat:private:wx_1', isOwnerSession: true },
      { sessionKey: 'qq:private:999', isOwnerSession: false },
    ]) {
      const r = await ext.hooks.onBeforeWake({
        ...bad,
        reason: 'proactiveCheck',
        recentUserText: '',
        config: cfg,
      });
      assert.equal(r.extraPrompt, undefined);
    }

    // 2. 初始空地 + 种子包：有事可做，首次 proactiveCheck 注入 <= 495 字简报
    const first = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'proactiveCheck',
      isOwnerSession: true,
      recentUserText: '',
      config: cfg,
    });
    assert.equal(first.skip, false);
    assert.equal(typeof first.extraPrompt, 'string');
    assert.ok(first.extraPrompt.length <= 495, `proactive extraPrompt 超长: ${first.extraPrompt.length}`);
    assert.match(first.extraPrompt, /主动逛园/);
    assert.match(first.extraPrompt, /严禁调生图/);
    assert.match(first.extraPrompt, /灌溉/);
    assert.match(first.extraPrompt, /标本/);

    // 3. 冷却 3 小时内不重复注入
    nowMs += 2 * 3600_000;
    const cooling = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'proactiveCheck',
      isOwnerSession: true,
      recentUserText: '',
      config: cfg,
    });
    assert.equal(cooling.extraPrompt, undefined);

    // 4. 冷却过后，但把菜园塞满且无待办/无种子/无可开垦/猫币不足：静默不注入
    nowMs += 2 * 3600_000;
    const storage = createFarmStorage({ dataDir: tmpDir });
    const { state } = storage.loadOwnerFarm({ farmNameFallback: cfg.farmName, nowMs });
    for (const k of ['1,1', '2,1', '1,2', '2,2']) {
      if (!state.tiles[k].plant) plantCrop(state, 'catgrass', k, nowMs);
      state.tiles[k].moisture = 60;
      state.tiles[k].plant.health = 100;
      state.tiles[k].plant.harvestReadyRounds = 0;
      state.tiles[k].leaves = 0;
    }
    state.coins = 0;
    state.seedPacks = {};
    state.basket = {};
    state.logs = state.logs.map((l) => ({ ...l, readByCat: true }));
    storage.saveOwnerFarm(state);

    const idle = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'proactiveCheck',
      isOwnerSession: true,
      recentUserText: '',
      config: cfg,
    });
    assert.equal(idle.extraPrompt, undefined);

    // 5. aiAutonomyMode === 'off' 绝不注入
    state.basket = { 'strawberry::2': { cropId: 'strawberry', star: 2, count: 2 } };
    storage.saveOwnerFarm(state);
    const offRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'proactiveCheck',
      isOwnerSession: true,
      recentUserText: '',
      config: { ...cfg, aiAutonomyMode: 'off' },
    });
    assert.equal(offRes.extraPrompt, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('onAfterReply 支持 8 连招（含灌溉/标本）及自主模式 care 与 aiReserveCoins 消费守卫', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-autonomy-combo-'));
  let nowMs = new Date('2026-12-25T11:00:00+08:00').getTime();
  try {
    const ext = createCatFarmExtension({ storageDir: tmpDir, nowFn: () => nowMs });
    const storage = createFarmStorage({ dataDir: tmpDir });
    const baseCfg = {
      farmName: '连招花园',
      aiAutonomyMode: 'full',
      aiProactiveCooldownHours: 3,
      aiReserveCoins: 0,
    };

    // 准备 Lv.2、有成熟草莓、空地、足够猫币、可开垦地块
    const { state } = storage.loadOwnerFarm({ farmNameFallback: baseCfg.farmName, nowMs });
    state.level = 2;
    state.coins = 200;
    plantCrop(state, 'strawberry', '1,1', nowMs);
    state.tiles['1,1'].moisture = 20;
    state.tiles['1,1'].plant.harvestReadyRounds = 1;
    state.tiles['1,1'].plant.stage = 3;
    storage.saveOwnerFarm(state);

    const directives = parseAiFarmDirectives([
      '[农场操作:收获]',
      '[农场操作:卖 果篮]',
      '[农场操作:开垦 3,1]',
      '[农场操作:买种 草莓 1]',
      '[农场操作:种 草莓 3,1]',
      '[农场操作:浇水 1,1]',
      '[农场操作:灌溉 3,1 65]',
      '[农场操作:拍照]',
      '[农场操作:标本 收藏 1,1]', // 第 9 条应被上限 8 截断
    ].join('\n'));
    assert.equal(directives.length, 8);
    assert.equal(directives[6].kind, 'irrigate');
    assert.equal(directives[6].target, '3,1');
    assert.equal(directives[6].mode, '65');

    const comboRes = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: true,
      messages: [
        '[农场操作:收获]\n[农场操作:卖 果篮]\n[农场操作:开垦 3,1]\n[农场操作:买种 草莓 1]\n[农场操作:种 草莓 3,1]\n[农场操作:浇水 1,1]\n[农场操作:灌溉 3,1 65]\n[农场操作:拍照]',
      ],
      config: baseCfg,
    });
    assert.equal(comboRes.executedCount, 8);
    assert.ok(comboRes.changedCount >= 6);
    assert.equal(comboRes.results[6].ok, true);

    const afterCombo = storage.loadOwnerFarm({ farmNameFallback: baseCfg.farmName, nowMs }).state;
    assert.equal(afterCombo.tiles['3,1'].unlocked, true);
    assert.equal(afterCombo.tiles['3,1'].plant?.cropId, 'strawberry');
    assert.equal(afterCombo.tiles['3,1'].irrigation.enabled, true);
    assert.equal(afterCombo.tiles['3,1'].irrigation.targetMoisture, 65);

    // 单独验证 标本 收藏 指令
    const colRes = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: true,
      messages: ['[农场操作:标本 收藏 1,1]'],
      config: baseCfg,
    });
    assert.equal(colRes.results[0].ok, true);
    assert.equal(colRes.results[0].kind, 'collection');
    const afterCol = storage.loadOwnerFarm({ farmNameFallback: baseCfg.farmName, nowMs }).state;
    assert.equal(afterCol.collection.length, 1);

    // 验证 care 模式拦截自主花钱，但放行照料
    nowMs += 4 * 3600_000;
    afterCol.coins = 100;
    afterCol.seedPacks = {};
    afterCol.tiles['3,1'].irrigation.enabled = false;
    afterCol.tiles['3,1'].moisture = 15;
    storage.saveOwnerFarm(afterCol);
    const careCfg = { ...baseCfg, aiAutonomyMode: 'care' };
    const wakeCare = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'proactiveCheck',
      isOwnerSession: true,
      recentUserText: '',
      config: careCfg,
    });
    assert.equal(typeof wakeCare.extraPrompt, 'string');
    const careReply = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: true,
      messages: ['[农场操作:买种 草莓 1]\n[农场操作:浇水 3,1]'],
      config: careCfg,
    });
    assert.equal(careReply.results[0].ok, false);
    assert.match(careReply.results[0].message, /日常管家/);
    assert.equal(careReply.results[1].ok, true);

    // 验证 aiReserveCoins 在自主回合拦截超额消费，但主人亲口嘱咐买东西放行
    nowMs += 4 * 3600_000;
    const reserveCfg = { ...baseCfg, aiAutonomyMode: 'full', aiReserveCoins: 95 };
    await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'proactiveCheck',
      isOwnerSession: true,
      recentUserText: '',
      config: reserveCfg,
    });
    const blockedSpend = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: true,
      messages: ['[农场操作:买种 草莓 2]'], // 花费 16 -> 剩余 84 < 保底 95
      config: reserveCfg,
    });
    assert.equal(blockedSpend.results[0].ok, false);
    assert.match(blockedSpend.results[0].message, /保底线/);

    // 主人亲口私聊嘱咐购买不受保底线限制
    await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      isOwnerSession: true,
      recentUserText: '帮我买两包草莓种子',
      config: reserveCfg,
    });
    const ownerSpend = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: true,
      messages: ['[农场操作:买种 草莓 2]'],
      config: reserveCfg,
    });
    assert.equal(ownerSpend.results[0].ok, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('/农场 自主 指令与 UI patrol_config 持久化自主园长设置', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-autonomy-cmd-'));
  try {
    const ext = createCatFarmExtension({ storageDir: tmpDir });
    const ctx = {
      sessionKey: 'qq:private:2032740452',
      kind: 'private',
      userId: '2032740452',
      isOwner: true,
      config: {},
    };

    const view1 = await ext.commands['/农场']({ ...ctx, args: '自主' });
    assert.match(view1.reply, /全权园长/);

    const setCare = await ext.commands['/农场']({ ...ctx, args: '自主 管家' });
    assert.match(setCare.reply, /日常管家/);

    const setOff = await ext.commands['/农场']({ ...ctx, args: '自主 关' });
    assert.match(setOff.reply, /关闭/);

    const uiRes = await ext.actions.uiAction.run({
      config: {},
      payload: {
        type: 'patrol_config',
        patrolTimes: '09:00,20:00',
        autonomyModeOverride: 'full',
        proactiveCooldownHours: 5,
        reserveCoins: 80,
      },
    });
    assert.equal(uiRes.ok, true);
    assert.equal(uiRes.statePayload.effectiveConfig.aiAutonomyMode, 'full');
    assert.equal(uiRes.statePayload.effectiveConfig.aiProactiveCooldownHours, 5);
    assert.equal(uiRes.statePayload.effectiveConfig.aiReserveCoins, 80);

    // onConfigChange 清除 override 回到插件设置
    await ext.hooks.onConfigChange({
      config: {
        aiAutonomyMode: 'care',
        aiProactiveCooldownHours: 2,
        aiReserveCoins: 30,
      },
    });
    const stAfterCfg = await ext.actions.uiState.run({
      config: {
        aiAutonomyMode: 'care',
        aiProactiveCooldownHours: 2,
        aiReserveCoins: 30,
      },
    });
    assert.equal(stAfterCfg.effectiveConfig.aiAutonomyMode, 'care');
    assert.equal(stAfterCfg.effectiveConfig.aiProactiveCooldownHours, 2);
    assert.equal(stAfterCfg.effectiveConfig.aiReserveCoins, 30);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('无坐标 [农场操作:开垦] 自动选择相邻地块，且「看看田」「没看见呀」触发带 <cat-reply> 提醒的注入', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-unlock-topic-'));
  let nowMs = new Date('2026-12-26T13:20:00+08:00').getTime();
  try {
    const ext = createCatFarmExtension({ storageDir: tmpDir, nowFn: () => nowMs });
    const storage = createFarmStorage({ dataDir: tmpDir });
    const cfg = { farmName: '基米花园' };

    const { state } = storage.loadOwnerFarm({ farmNameFallback: cfg.farmName, nowMs });
    state.coins = 100;
    storage.saveOwnerFarm(state);

    // 1. 解析并执行无坐标 [农场操作:开垦]
    const parsed = parseAiFarmDirectives('[农场操作:开垦]\n[农场操作:拍照]');
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].kind, 'unlock');
    assert.equal(parsed[0].coord, '');

    const res = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: true,
      messages: ['好耶，开地！\n[农场操作:开垦]'],
      config: cfg,
    });
    assert.equal(res.results[0].ok, true);
    const after = storage.loadOwnerFarm({ farmNameFallback: cfg.farmName, nowMs }).state;
    assert.equal(after.tiles['3,1'].unlocked, true);
    assert.equal(after.coins, 60);

    // 2. 话题词「看看田」与后续「没看见呀」均触发注入并包含 <cat-reply> 内置要求
    const seeRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      isOwnerSession: true,
      recentUserText: '看看田',
      config: cfg,
    });
    assert.equal(typeof seeRes.extraPrompt, 'string');
    assert.ok(seeRes.extraPrompt.length <= 420, `看看田 extraPrompt 超长: ${seeRes.extraPrompt.length}`);
    assert.match(seeRes.extraPrompt, /<cat-reply>/);

    nowMs += 30_000;
    const missRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      isOwnerSession: true,
      recentUserText: '没看见呀',
      config: cfg,
    });
    assert.equal(typeof missRes.extraPrompt, 'string');
    assert.ok(missRes.extraPrompt.length <= 420, `没看见呀 extraPrompt 超长: ${missRes.extraPrompt.length}`);
    assert.match(missRes.extraPrompt, /<cat-reply>/);

    const shopRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      isOwnerSession: true,
      recentUserText: '卖果子买点种子',
      config: cfg,
    });
    assert.ok(shopRes.extraPrompt.length <= 495, `商店 extraPrompt 超长: ${shopRes.extraPrompt.length}`);
    assert.match(shopRes.extraPrompt, /<cat-reply>/);

    const logRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      isOwnerSession: true,
      recentUserText: '看看农场日志',
      config: cfg,
    });
    assert.ok(logRes.extraPrompt.length <= 495, `日志 extraPrompt 超长: ${logRes.extraPrompt.length}`);
    assert.match(logRes.extraPrompt, /<cat-reply>/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
