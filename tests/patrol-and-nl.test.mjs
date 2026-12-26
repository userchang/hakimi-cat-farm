import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  appendFarmLog,
  countUnreadLogs,
  getActionTagMeta,
  markLogsRead,
  summarizeUnreadLogsForCat,
} from '../src/engine/logs.mjs';
import { createInitialFarmState, normalizeFarmState } from '../src/engine/state.mjs';
import {
  evaluateScheduledPatrolSlot,
  plantCrop,
  runScheduledPatrol,
  updatePatrolSchedule,
} from '../src/engine/actions.mjs';
import { parseNaturalFarmCommand } from '../src/commands/natural-language.mjs';
import { createCatFarmExtension } from '../index.mjs';

test('日志行为标签、双向已读计数与未读聚合摘要防漏读', () => {
  const state = createInitialFarmState({ nowMs: 1_000_000 });
  const e1 = appendFarmLog(state, { actor: 'owner', source: 'console', action: 'water', summary: '智能补水 2 格' });
  const e2 = appendFarmLog(state, { actor: 'owner', source: 'qq', action: 'plant', summary: '在 1行1列 种下草莓' });
  const e3 = appendFarmLog(state, { actor: 'owner', source: 'qq', action: 'note', summary: '主人留言：「记得看草莓」' });
  const e4 = appendFarmLog(state, { actor: 'cat', source: 'ai-patrol', action: 'patrol', summary: '猫猫巡园一次' });

  assert.equal(getActionTagMeta('water').label, '💧 浇水');
  assert.equal(getActionTagMeta('施肥').label, '🧪 施肥');
  assert.equal(e1.actionTag, '💧 浇水');
  assert.equal(e2.actionTag, '🌱 播种');
  assert.equal(e3.actionTag, '✏️ 留言');
  assert.equal(e4.actionTag, '🐾 巡园');

  // owner 写的日志对 owner 已读、对 cat 未读；cat 写的对 owner 未读、对 cat 已读
  assert.equal(countUnreadLogs(state, 'cat'), 3);
  assert.equal(countUnreadLogs(state, 'owner'), 1);

  const digest = summarizeUnreadLogsForCat(state);
  assert.equal(digest.unreadCount, 3);
  assert.match(digest.summaryText, /浇水/);
  assert.match(digest.summaryText, /播种/);
  assert.match(digest.summaryText, /记得看草莓/);

  assert.equal(markLogsRead(state, 'cat', digest.maxSeq), 3);
  assert.equal(countUnreadLogs(state, 'cat'), 0);
  assert.equal(markLogsRead(state, 'owner'), 1);
  assert.equal(countUnreadLogs(state, 'owner'), 0);
});

test('定时与条件巡园：到点命中、同槽防重、条件门控与自动照料战报', () => {
  const now = new Date('2026-12-17T09:00:30+08:00').getTime();
  const state = createInitialFarmState({ nowMs: now });
  updatePatrolSchedule(state, {
    modeOverride: 'ai-patrol',
    patrolTimes: '09:00,18:00',
    patrolCondition: 'on_need',
    patrolActions: { water: true, harvest: true, compost: false },
    patrolReportMode: 'photo_text',
  });

  // 健康无待办时不触发
  const cfg = { autoCareMode: 'ai-patrol', patrolTimes: '09:00,18:00' };
  const slot1 = evaluateScheduledPatrolSlot(state, cfg, now);
  assert.equal(slot1.due, true);
  const skipRes = runScheduledPatrol(state, cfg, now, { slotKey: slot1.slotKey });
  assert.equal(skipRes.ran, false);
  assert.equal(skipRes.reason, 'condition_not_met');

  // 同一个时间槽内不再重复触发
  const slotRepeat = evaluateScheduledPatrolSlot(state, cfg, now + 15_000);
  assert.equal(slotRepeat.due, false);
  assert.equal(slotRepeat.reason, 'already_ran_slot');

  // 制造偏干与可收获，触发 18:00 槽位执行补水+收获
  plantCrop(state, 'strawberry', '1,1', now);
  state.tiles['1,1'].moisture = 20;
  state.tiles['1,1'].plant.harvestReadyRounds = 1;
  const evening = new Date('2026-12-17T18:00:15+08:00').getTime();
  const slot2 = evaluateScheduledPatrolSlot(state, cfg, evening);
  assert.equal(slot2.due, true);
  const ranRes = runScheduledPatrol(state, cfg, evening, { slotKey: slot2.slotKey });
  assert.equal(ranRes.ran, true);
  assert.equal(ranRes.didReport, true);
  assert.ok(ranRes.actionsDone.length >= 2);
  assert.match(ranRes.reportText, /刚去「.+」转了一圈/);
  assert.match(ranRes.reportText, /浇了水/);
  assert.match(ranRes.reportText, /收进了果篮/);
  assert.doesNotMatch(ranRes.reportText, /→|1,1:|×\d|\/农场/);
  assert.equal(state.tiles['1,1'].plant.harvestReadyRounds, 0);
  assert.ok(state.tiles['1,1'].moisture >= 50);
});

test('自然语言意图识别与 QQ 群聊零干扰硬隔离', async () => {
  assert.deepEqual(parseNaturalFarmCommand('拍一张农场的照片给我', '基米花园'), { type: 'command', args: '拍照' });
  assert.deepEqual(parseNaturalFarmCommand('去看一圈农场的作物', '基米花园'), { type: 'patrol_inspect', doCare: false });
  assert.deepEqual(parseNaturalFarmCommand('帮我把农场的菜收了', '基米花园'), { type: 'command', args: '收' });
  assert.deepEqual(parseNaturalFarmCommand('给菜园1行2列浇水', '基米花园'), { type: 'command', args: '水 1行2列' });
  assert.equal(parseNaturalFarmCommand('你觉得我们农场好看吗', '基米花园'), null);
  assert.equal(parseNaturalFarmCommand('今天晚饭吃什么', '基米花园'), null);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-nl-'));
  try {
    const ext = createCatFarmExtension({ storageDir: tmpDir });
    // 群聊中 @猫猫 询问农场：钩子绝不拦截、绝不损坏原本聊天流程
    const grpRes = await ext.hooks.onMessage({
      sessionKey: 'qq:group:123456',
      kind: 'group',
      isOwner: true,
      text: '拍一张农场的照片给我',
      config: {},
    });
    assert.deepEqual(grpRes, {});

    // 微信通道静默跳过
    const wxRes = await ext.hooks.onMessage({
      sessionKey: 'wechat:private:wxid_1',
      incomingChannel: 'wechat',
      kind: 'private',
      isOwner: true,
      text: '拍一张农场的照片给我',
      config: {},
    });
    assert.deepEqual(wxRes, {});

    // v1.2.1 策略：只有 /农场 命令走 0-Token，自然语言统一放行交由大模型通过 onBeforeWake + onAfterReply 精准操控
    const privRes = await ext.hooks.onMessage({
      sessionKey: 'qq:private:10001',
      kind: 'private',
      userId: '10001',
      isOwner: true,
      text: '拍一张农场的照片给我',
      config: {},
    });
    assert.deepEqual(privRes, {});

    const slashRes = await ext.commands['/农场']({
      sessionKey: 'qq:private:10001',
      kind: 'private',
      userId: '10001',
      isOwner: true,
      args: '帮',
      config: {},
    });
    assert.equal(slashRes.handled, true);
    assert.match(slashRes.reply, /\/农场/);
    // 系统设置改动（改名、开启/关闭巡园、巡园时刻调整）不写入共同日志，只记录实际农场操作
    const tmpCfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-logfilter-'));
    try {
      const extCfg = createCatFarmExtension({ storageDir: tmpCfgDir });
      await extCfg.actions.uiAction.run({ config: {}, payload: { type: 'rename', name: '新测试菜园' } });
      await extCfg.actions.uiAction.run({ config: {}, payload: { type: 'autocare', mode: 'ai-patrol' } });
      await extCfg.actions.uiAction.run({ config: {}, payload: { type: 'patrol_config', patrolTimes: '10:00,20:00' } });
      const stAfterSettings = await extCfg.actions.uiState.run({ config: {} });
      assert.equal(stAfterSettings.logs.length, 0);

      await extCfg.actions.uiAction.run({ config: {}, payload: { type: 'water', target: '1,1' } });
      const stAfterWater = await extCfg.actions.uiState.run({ config: {} });
      assert.equal(stAfterWater.logs.length, 1);
      assert.equal(stAfterWater.logs[0].action, 'water');

      // normalizeFarmState 自动清除历史遗留的系统设置日志，保留真实农场记录
      const normClean = normalizeFarmState({
        logs: [
          { action: 'rename', summary: '已将农场招牌改名为「测试园」' },
          { action: 'update', summary: '已切换自动打理模式为 ai-patrol' },
          { action: 'update', summary: '已开启宠物主动提醒（仅在允许时段且有待办时限频提醒）' },
          { action: 'plant', summary: '在 (1,2) 种下了「猫草」' },
        ],
      }, '测试园');
      assert.equal(normClean.logs.length, 1);
      assert.equal(normClean.logs[0].action, 'plant');
    } finally {
      fs.rmSync(tmpCfgDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('onBeforeWake 按 QQ 主人私聊与农场话题门控注入 extraPrompt 并标记猫猫已读', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catfarm-wake-'));
  try {
    const ext = createCatFarmExtension({ storageDir: tmpDir });
    const cfg = { farmName: '测试小菜园' };

    // 先在控制台写一条留言，确保存在主人未读日志
    await ext.actions.uiAction.run({
      config: cfg,
      payload: { type: 'note', text: '帮我看看农场' },
    });

    // 1. 普通闲聊：不注入 extraPrompt，且日志仍保持猫猫未读
    const chatRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: true,
      recentUserText: '今天晚饭吃什么',
    });
    assert.equal(chatRes.skip, false);
    assert.equal(chatRes.extraPrompt, undefined);

    // 2. 群聊 / 微信 / 非主人私聊即使提到农场也绝不注入
    const grpRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:group:123456',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: false,
      recentUserText: '基米给你装的农场看见了吗',
    });
    assert.equal(grpRes.extraPrompt, undefined);

    const wechatRes = await ext.hooks.onBeforeWake({
      sessionKey: 'wechat:private:abc',
      reason: 'wechat:new_messages',
      config: cfg,
      isOwnerSession: true,
      recentUserText: '基米给你装的农场看见了吗',
    });
    assert.equal(wechatRes.extraPrompt, undefined);

    const nonOwnerRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:999999',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: false,
      recentUserText: '基米给你装的农场看见了吗',
    });
    assert.equal(nonOwnerRes.extraPrompt, undefined);

    // 3. QQ 主人私聊提到农场/自定义农场名：注入精简 extraPrompt 并自动标记 readByCat = true
    const farmRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: true,
      recentUserText: '基米给你装的农场看见了吗',
    });
    assert.equal(farmRes.skip, false);
    assert.equal(typeof farmRes.extraPrompt, 'string');
    assert.ok(farmRes.extraPrompt.length <= 420);
    assert.match(farmRes.extraPrompt, /猫猫农场\(cat-farm\)/);
    assert.match(farmRes.extraPrompt, /帮我看看农场/);

    const stAfter = await ext.actions.uiState.run({ config: cfg });
    assert.equal(countUnreadLogs(stAfter.state, 'cat'), 0);

    // 4. 支持自定义农场名称直接触发话题门控
    await ext.actions.uiAction.run({
      config: cfg,
      payload: { type: 'rename', name: '向阳草莓屋' },
    });
    const customNameRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: true,
      recentUserText: '向阳草莓屋今天怎么样了',
    });
    assert.match(customNameRes.extraPrompt || '', /向阳草莓屋/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('hooks.onTick 兼容 agy-hakimipara v4.4.2 定时巡园协议（宽窗口、幂等去重、纯文本降级与 OneBot 发图优先）', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catfarm-ontick-'));
  try {
    let sentPhotoCalls = 0;
    let mockSendShouldFail = false;
    const mockFetch = async (url) => {
      if (String(url).includes('/send_private_msg')) {
        sentPhotoCalls += 1;
        if (mockSendShouldFail) {
          return new Response('server error', { status: 500 });
        }
        return new Response(JSON.stringify({ status: 'ok', retcode: 0, data: { message_id: 42 } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    };

    const morning0900 = new Date('2026-12-21T09:00:10+08:00').getTime();
    const morning0908 = new Date('2026-12-21T09:08:00+08:00').getTime();
    const morning0911 = new Date('2026-12-21T09:11:00+08:00').getTime();
    const evening2005 = new Date('2026-12-21T20:05:00+08:00').getTime();

    const ext = createCatFarmExtension({ storageDir: tmpDir, fetchImpl: mockFetch });
    const baseCfg = {
      farmName: '测试巡园菜园',
      autoCareMode: 'off',
      patrolTimes: '09:00,20:00',
      patrolCondition: 'on_need',
      patrolActions: 'water,harvest',
    };

    // 1. off 模式直接返回空 deliveries
    const offRes = await ext.hooks.onTick({ nowMs: morning0900, config: baseCfg });
    assert.deepEqual(offRes, { deliveries: [] });

    // 2. 开启巡园，但超出 +10 分钟窗口 (09:11) 不触发
    const patrolCfg = { ...baseCfg, autoCareMode: 'ai-patrol' };
    const outOfWindowRes = await ext.hooks.onTick({ nowMs: morning0911, config: patrolCfg });
    assert.deepEqual(outOfWindowRes, { deliveries: [] });

    // 3. 制造待办作物并在 09:08（宽窗口内）触发 -> 执行照料、记录 slotKey、返回 v4.4.2 合规纯文本（无 imagePath、<= 500 字）
    await ext.actions.uiAction.run({ config: patrolCfg, payload: { type: 'plant', crop: 'strawberry', coord: '1,1' } });
    const ownerJsonPath = path.join(tmpDir, 'owner.json');
    const stData = JSON.parse(fs.readFileSync(ownerJsonPath, 'utf8'));
    stData.tiles['1,1'].moisture = 18;
    stData.tiles['1,1'].plant.harvestReadyRounds = 1;
    stData.autoCare.modeOverride = 'ai-patrol';
    stData.autoCare.patrolTimes = ['09:00', '20:00'];
    stData.autoCare.patrolActions = { water: true, harvest: true, compost: false };
    fs.writeFileSync(ownerJsonPath, JSON.stringify(stData, null, 2));

    const tickRes = await ext.hooks.onTick({ nowMs: morning0908, config: patrolCfg });
    assert.equal(Array.isArray(tickRes.deliveries), true);
    assert.equal(tickRes.deliveries.length, 1);
    assert.equal(tickRes.deliveries[0].target, 'owner_private');
    assert.equal(Object.hasOwn(tickRes.deliveries[0], 'imagePath'), false);
    assert.ok(tickRes.deliveries[0].text.length > 0 && tickRes.deliveries[0].text.length <= 500);
    assert.match(tickRes.deliveries[0].text, /刚去「.+」转了一圈/);
    assert.match(tickRes.deliveries[0].text, /浇了水/);
    assert.match(tickRes.deliveries[0].text, /收进了果篮/);
    assert.doesNotMatch(tickRes.deliveries[0].text, /→|1,1:|×\d|\/农场/);

    const stAfter = JSON.parse(fs.readFileSync(ownerJsonPath, 'utf8'));
    assert.equal(stAfter.autoCare.lastPatrolSlotKey, '2026-12-21_09:00');
    assert.equal(stAfter.tiles['1,1'].plant.harvestReadyRounds, 0);
    assert.ok(stAfter.tiles['1,1'].moisture >= 50);

    // 4. 同一槽位重复调用幂等返回空
    const dupRes = await ext.hooks.onTick({ nowMs: morning0908 + 30_000, config: patrolCfg });
    assert.deepEqual(dupRes, { deliveries: [] });

    // 5. 配置 ownerQqForWebPhoto + onebotHttpUrl 且发图成功时：直发照片并返回空 deliveries 防止重复文字
    stAfter.tiles['1,1'].moisture = 18;
    fs.writeFileSync(ownerJsonPath, JSON.stringify(stAfter, null, 2));
    const photoCfg = {
      ...patrolCfg,
      ownerQqForWebPhoto: '10001',
      onebotHttpUrl: 'http://127.0.0.1:3000',
      onebotAccessToken: 'mock-tok',
    };
    const photoRes = await ext.hooks.onTick({ nowMs: evening2005, config: photoCfg });
    assert.equal(sentPhotoCalls, 1);
    assert.deepEqual(photoRes, { deliveries: [] });

    // 6. OneBot HTTP 发图失败时自动降级返回纯文本 deliveries
    const stAfter2 = JSON.parse(fs.readFileSync(ownerJsonPath, 'utf8'));
    stAfter2.tiles['1,1'].moisture = 18;
    stAfter2.autoCare.patrolTimes = ['09:00', '20:00', '21:00'];
    fs.writeFileSync(ownerJsonPath, JSON.stringify(stAfter2, null, 2));
    mockSendShouldFail = true;
    const fallbackTime = new Date('2026-12-21T21:02:00+08:00').getTime();
    const fallbackRes = await ext.hooks.onTick({ nowMs: fallbackTime, config: photoCfg });
    assert.equal(sentPhotoCalls, 2);
    assert.equal(fallbackRes.deliveries.length, 1);
    assert.equal(Object.hasOwn(fallbackRes.deliveries[0], 'imagePath'), false);
    assert.equal(fallbackRes.deliveries[0].target, 'owner_private');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
