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
  assert.match(ranRes.reportText, /巡园战报/);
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
