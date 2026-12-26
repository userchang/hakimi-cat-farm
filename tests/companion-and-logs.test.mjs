import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { classifySystemMood, nudgeSystemMood, readSystemMood } from '../src/companion-bridge.mjs';
import { buildCatCaption } from '../src/commands/persona.mjs';
import { createFarmCommandHandler } from '../src/commands/router.mjs';
import { addFarmNote, feedCatnip, harvestCrops } from '../src/engine/actions.mjs';
import { appendFarmLog, countUnreadLogs, formatFarmLogsForCat, formatFarmLogsText, formatLocalDateKey, markLogsRead, MAX_FARM_LOGS, parseLogSeqList, queryFarmLogs } from '../src/engine/logs.mjs';
import { createInitialFarmState, normalizeFarmState } from '../src/engine/state.mjs';
import { buildFarmPosterSvg } from '../src/render/poster-svg.mjs';
import { createFarmStorage } from '../src/storage.mjs';
import { createCatFarmExtension } from '../index.mjs';

test('系统内置心情桥接：8 档分类、半衰期衰减、品质加成及负向零惩罚', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-farm-mood-'));
  const moodFile = path.join(tmpDir, 'companion-state.json');
  const noon = new Date('2026-12-16T12:00:00+08:00').getTime();

  try {
    // 1. 文件不存在时退回日间基线 (v=12, a=48 => calm 平静自然, +0%)
    const base = readSystemMood({ stateFilePath: moodFile, nowMs: noon });
    assert.equal(base.mood.key, 'calm');
    assert.equal(base.qualityBonusPct, 0);
    assert.equal(base.qualityMult, 1.0);

    // 2. 兴高采烈 -> +10% 品质加成
    fs.writeFileSync(moodFile, JSON.stringify({ valence: 62, arousal: 72, moodUpdatedAt: noon }), 'utf8');
    const ecstatic = readSystemMood({ stateFilePath: moodFile, nowMs: noon });
    assert.equal(ecstatic.mood.key, 'ecstatic');
    assert.equal(ecstatic.qualityBonusPct, 10);
    assert.equal(ecstatic.qualityMult, 1.1);

    // 3. 惬意舒心 / 精神亢奋 -> +5% 品质加成
    fs.writeFileSync(moodFile, JSON.stringify({ valence: 28, arousal: 46, moodUpdatedAt: noon }), 'utf8');
    const cozy = readSystemMood({ stateFilePath: moodFile, nowMs: noon });
    assert.equal(cozy.mood.key, 'cozy');
    assert.equal(cozy.qualityBonusPct, 5);
    assert.equal(cozy.qualityMult, 1.05);

    // 4. 负向心情（烦躁/低落/犯困）零惩罚 -> +0%
    fs.writeFileSync(moodFile, JSON.stringify({ valence: -40, arousal: 65, moodUpdatedAt: noon }), 'utf8');
    const annoyed = readSystemMood({ stateFilePath: moodFile, nowMs: noon });
    assert.equal(annoyed.mood.key, 'annoyed');
    assert.equal(annoyed.qualityBonusPct, 0);
    assert.equal(annoyed.qualityMult, 1.0);

    assert.equal(classifySystemMood(-40, 40).key, 'down');
    assert.equal(classifySystemMood(-16, 40).key, 'gloomy');
    assert.equal(classifySystemMood(10, 20).key, 'sleepy');
    assert.equal(classifySystemMood(0, 75).key, 'hyper');

    // 5. 3 小时半衰期衰减（向基线 12/48 靠近约一半）
    fs.writeFileSync(moodFile, JSON.stringify({ valence: 52, arousal: 68, moodUpdatedAt: noon }), 'utf8');
    const decayed3h = readSystemMood({ stateFilePath: moodFile, nowMs: noon + 3 * 3600_000 });
    assert.equal(decayed3h.valence, 32); // 12 + (52 - 12) * 0.5
    assert.equal(decayed3h.arousal, 58); // 48 + (68 - 48) * 0.5

    // 6. 微调增量限幅 [-10, 10] 并持久化写回
    fs.writeFileSync(moodFile, JSON.stringify({ valence: 12, arousal: 48, moodUpdatedAt: noon }), 'utf8');
    const nudged = nudgeSystemMood({ dValence: 6, dArousal: 4, reason: '喂猫薄荷', stateFilePath: moodFile, nowMs: noon });
    assert.equal(nudged.valence, 18);
    assert.equal(nudged.arousal, 52);
    assert.equal(nudged.mood.key, 'cozy');
    const saved = JSON.parse(fs.readFileSync(moodFile, 'utf8'));
    assert.equal(saved.valence, 18);
    assert.equal(saved.lastReason, '喂猫薄荷');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('喂猫薄荷 3h 冷却 (+6/+4) 与高星收获每日至多 2 次 (+2/+1) 缩减联动', () => {
  const t0 = new Date('2026-12-16T10:00:00+08:00').getTime();
  const state = createInitialFarmState({ farmName: '联调园', nowMs: t0 });
  state.basket.catnip_s3 = { cropId: 'catnip', qualityScore: 70, count: 2 };

  // 1. 喂薄荷成功 (+6 / +4)
  const f1 = feedCatnip(state, t0);
  assert.equal(f1.ok, true);
  assert.deepEqual(f1.moodDelta, { dValence: 6, dArousal: 4, reason: '在猫猫农场吃了香喷喷的猫薄荷' });

  // 2. 1 小时内再喂被 3h 冷却拦截
  const f2 = feedCatnip(state, t0 + 3600_000);
  assert.equal(f2.ok, false);
  assert.match(f2.message, /冷却 3 小时/);

  // 3. 3 小时后可再次喂食
  const f3 = feedCatnip(state, t0 + 3 * 3600_000 + 1000);
  assert.equal(f3.ok, true);
  assert.equal(f3.moodDelta.dValence, 6);

  // 4. ★4/★5 收获每日最多触发 2 次 (+2/+1)
  const maturePlant = (id, q) => ({
    cropId: id,
    plantedAt: t0 - 10_000_000,
    stage: 3,
    progress: 100,
    health: 95,
    qualityScore: q,
    careScore: 90,
    careTicks: 20,
    fertilizedBoost: false,
    harvestReadyRounds: 1,
    pollinatedCharges: 0,
    seedTier: 3,
  });

  state.tiles['1,1'].plant = maturePlant('wheat', 85); // ★4 珍品
  const h1 = harvestCrops(state, '1,1', t0);
  assert.equal(h1.ok, true);
  assert.deepEqual(h1.moodDelta, { dValence: 2, dArousal: 1, reason: '在猫猫农场丰收了高星级精品果实' });

  state.tiles['1,2'].plant = maturePlant('strawberry', 95); // ★5 传世
  const h2 = harvestCrops(state, '1,2', t0 + 60_000);
  assert.equal(h2.ok, true);
  assert.deepEqual(h2.moodDelta, { dValence: 2, dArousal: 1, reason: '在猫猫农场丰收了高星级精品果实' });

  state.tiles['2,1'].plant = maturePlant('tomato', 88); // 第 3 次高星应达上限
  const h3 = harvestCrops(state, '2,1', t0 + 120_000);
  assert.equal(h3.ok, true);
  assert.equal(h3.moodDelta, null);
});

test('共同日志模块与 /农场 日志 /农场 留言 指令全链路', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-farm-logs-'));
  const moodFile = path.join(tmpDir, 'companion-state.json');
  const t0 = new Date('2026-12-16T14:00:00+08:00').getTime();

  try {
    // 1. 超过 MAX_FARM_LOGS (100) 自动裁剪保留最新 100 条
    const s = createInitialFarmState({ nowMs: t0 });
    for (let i = 1; i <= 115; i += 1) {
      appendFarmLog(s, {
        actor: i % 2 === 0 ? 'cat' : 'owner',
        source: i % 2 === 0 ? 'auto-rule' : 'qq',
        action: 'water',
        summary: `日志条 #${i}`,
        nowMs: t0 + i * 1000,
      });
    }
    assert.equal(s.logs.length, MAX_FARM_LOGS);
    const ownerOnly = queryFarmLogs(s, { actor: 'owner', limit: 5 });
    assert.equal(ownerOnly.length, 5);
    assert.ok(ownerOnly.every((it) => it.actor === 'owner'));
    assert.match(formatFarmLogsText(s, { actor: 'cat', limit: 3 }), /猫猫记录/);

    const catView = formatFarmLogsForCat(s, { limit: 6 });
    assert.ok(catView.ownerRecentActions.length <= 4);
    assert.ok(catView.catRecentActions.length <= 3);

    // 2. addFarmNote 校验
    assert.equal(addFarmNote(s, '   ', t0).ok, false);
    const noteRes = addFarmNote(s, '给小草莓晒太阳', t0);
    assert.equal(noteRes.ok, true);
    assert.equal(noteRes.noteText, '给小草莓晒太阳');

    // 3. 路由测试：/农场 留言 -> /农场 浇水 -> /农场 日志 主人 -> /农场 喂薄荷 同步系统心情
    fs.writeFileSync(moodFile, JSON.stringify({ valence: 12, arousal: 48, moodUpdatedAt: t0 }), 'utf8');
    const storage = createFarmStorage({ dataDir: tmpDir });
    const loaded = storage.loadOwnerFarm({ farmNameFallback: '共用小院', nowMs: t0 });
    loaded.state.basket.catnip_s3 = { cropId: 'catnip', qualityScore: 72, count: 1 };
    storage.saveOwnerFarm(loaded.state);

    const handler = createFarmCommandHandler({
      storage,
      companionStatePath: moodFile,
      nowFn: () => t0,
      sendPhotoImpl: async () => ({ sent: true, messageId: 1 }),
    });
    const ctx = {
      sessionKey: 'qq:private:123456',
      kind: 'private',
      userId: '123456',
      isOwner: true,
      config: { farmName: '共用小院', onebotHttpUrl: 'http://127.0.0.1:3000' },
    };

    const rNote = await handler.handleCommand({ ...ctx, args: '留言 今晚记得收萝卜' });
    assert.equal(rNote.handled, true);
    assert.match(rNote.reply, /今晚记得收萝卜/);

    const rWater = await handler.handleCommand({ ...ctx, args: '浇水' });
    assert.equal(rWater.handled, true);

    const rLogs = await handler.handleCommand({ ...ctx, args: '日志 主人' });
    assert.equal(rLogs.handled, true);
    assert.match(rLogs.reply, /今晚记得收萝卜/);

    const rFeed = await handler.handleCommand({ ...ctx, args: '喂薄荷' });
    assert.equal(rFeed.handled, true);
    const afterMood = readSystemMood({ stateFilePath: moodFile, nowMs: t0 });
    assert.equal(afterMood.valence, 18); // 12 + 6
    assert.equal(afterMood.arousal, 52); // 48 + 4
    assert.equal(afterMood.mood.key, 'cozy');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('去除「橘团子」固定称呼与固定配文模板，及 UI 无 window.prompt 内联编辑校验', () => {
  const t0 = new Date('2026-12-16T11:30:00+08:00').getTime();
  const s = createInitialFarmState({ farmName: '我的小院', nowMs: t0 });
  assert.equal(s.cat.name, '');

  const normLegacy = normalizeFarmState({ cat: { name: '橘团子' } }, '我的小院', t0);
  assert.equal(normLegacy.cat.name, '');

  s.tiles['1,1'].moisture = 15;
  s.tiles['1,1'].plant = { cropId: 'strawberry', germinated: true, stage: 1, qualityScore: 70, health: 90, harvestReadyRounds: 0 };
  const caption = buildCatCaption(s, '实拍已生成', { personaTone: 'tsundere' }, t0);
  assert.doesNotMatch(caption, /橘团子|本喵|主人快看|呼噜/);
  assert.match(caption, /🌿 实拍已生成/);
  assert.match(caption, /📌 偏干\(1格\)/);

  const svg = buildFarmPosterSvg(s, {}, t0, 'Microsoft YaHei, sans-serif', { valence: 20, arousal: 50, mood: { icon: '😊', label: '惬意舒心', color: '#10b981' }, qualityBonusPct: 5 });
  assert.doesNotMatch(svg, /惬意舒心|橘团子|踩奶/);
  assert.match(svg, /我的小院/);
  assert.match(svg, /猫币/);

  const clientJs = fs.readFileSync(new URL('../src/web/ui-client.js', import.meta.url), 'utf8');
  assert.doesNotMatch(clientJs, /window\.prompt\s*\(/);
  assert.doesNotMatch(clientJs, /橘团子/);
  assert.match(clientJs, /renameInput/);
  assert.match(clientJs, /noticeSlot/);
  assert.match(clientJs, /data-log-select/);
  assert.match(clientJs, /mark-one-read/);
  assert.match(clientJs, /mark-selected-read/);
  assert.match(clientJs, /'ai-reply'/);
  assert.match(clientJs, /cat_unread/);

  const widgetJs = fs.readFileSync(new URL('../scripts/cat-farm-console-widget.js', import.meta.url), 'utf8');
  assert.match(widgetJs, /data-cf-log-select/);
  assert.match(widgetJs, /mark-one-read/);
  assert.match(widgetJs, /mark-selected-read/);
});

test('双向日志选择性已读：主人 UI/QQ 单条多选已读 + 猫猫读取/勾选已读/留言闭环', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catfarm-log-read-'));
  const t0 = new Date('2026-12-17T15:00:00+08:00').getTime();

  try {
    // 1. 引擎 parseLogSeqList 与 markLogsRead 按 ids/seqs 选择性标记
    assert.deepEqual(parseLogSeqList(['#2', '4, 6', '2、8']), [2, 4, 6, 8]);
    const st = createInitialFarmState({ farmName: '选择已读园', nowMs: t0 });
    const l1 = appendFarmLog(st, { actor: 'cat', source: 'ai-patrol', action: 'water', summary: '猫猫浇水1', nowMs: t0 + 1000 });
    const l2 = appendFarmLog(st, { actor: 'cat', source: 'ai-patrol', action: 'harvest', summary: '猫猫收获2', nowMs: t0 + 2000 });
    const l3 = appendFarmLog(st, { actor: 'owner', source: 'qq', action: 'note', summary: '主人留言3', nowMs: t0 + 3000 });
    const l4 = appendFarmLog(st, { actor: 'farm', source: 'sim', action: 'grow', summary: '菜园生长4', nowMs: t0 + 4000 });

    assert.equal(countUnreadLogs(st, 'owner'), 3); // l1, l2, l4
    assert.equal(countUnreadLogs(st, 'cat'), 2); // l3, l4

    assert.equal(markLogsRead(st, 'owner', { ids: [l2.id] }), 1);
    assert.equal(l2.readByOwner, true);
    assert.equal(l1.readByOwner, false);
    assert.equal(l4.readByOwner, false);
    assert.equal(countUnreadLogs(st, 'owner'), 2);

    assert.equal(markLogsRead(st, 'cat', { seqs: [l3.seq] }), 1);
    assert.equal(l3.readByCat, true);
    assert.equal(l4.readByCat, false);
    assert.equal(countUnreadLogs(st, 'cat'), 1);

    // 2. 扩展全链路：uiAction 多选标记 + /农场 日志 未读/已读 <编号> + onBeforeWake/onAfterReply 猫猫标已读与留言
    const sentTexts = [];
    const ext = createCatFarmExtension({
      storageDir: tmpDir,
      nowFn: () => t0,
      fetchImpl: async (_url, init) => {
        if (init?.body) {
          const payload = JSON.parse(init.body);
          if (payload?.message) {
            const msgStr = Array.isArray(payload.message)
              ? payload.message.map((seg) => seg?.data?.text || '').join('')
              : String(payload.message);
            if (msgStr) sentTexts.push(msgStr);
          }
        }
        return { ok: true, json: async () => ({ status: 'ok', retcode: 0, data: { message_id: 99 } }) };
      },
    });
    const cfg = { farmName: '选择已读园', onebotHttpUrl: 'http://127.0.0.1:3000' };

    // 主人写 2 条主人留言（猫未读 #1, #2），再注入 2 条猫巡园日志（主人未读 #3, #4）
    await ext.actions.uiAction.run({ config: cfg, payload: { type: 'note', text: '帮我看草莓' } });
    await ext.actions.uiAction.run({ config: cfg, payload: { type: 'note', text: '记得补水' } });
    const loadedState = ext.actions.uiState.run({ config: cfg });
    const stBefore = (await loadedState).state;
    // 通过控制台动作产生一条猫猫/菜园相关记录给主人选择性标已读
    const storageDirect = createFarmStorage({ dataDir: tmpDir });
    const directLoaded = storageDirect.loadOwnerFarm({ farmNameFallback: '选择已读园', nowMs: t0 });
    const catLogA = appendFarmLog(directLoaded.state, { actor: 'cat', source: 'ai-patrol', action: 'water', summary: '猫巡园浇水A', nowMs: t0 + 10_000 });
    const catLogB = appendFarmLog(directLoaded.state, { actor: 'cat', source: 'ai-patrol', action: 'harvest', summary: '猫巡园收获B', nowMs: t0 + 20_000 });
    const farmLogC = appendFarmLog(directLoaded.state, { actor: 'farm', source: 'sim', action: 'grow', summary: '草莓长好了C', nowMs: t0 + 30_000 });
    storageDirect.saveOwnerFarm(directLoaded.state);

    assert.ok(stBefore.farmName);
    // 2a. uiAction 仅标记选中的 1 条主人未读，其余两条保持未读
    const uiMarkOne = await ext.actions.uiAction.run({
      config: cfg,
      payload: { type: 'mark_logs_read', reader: 'owner', ids: [catLogA.id] },
    });
    assert.equal(uiMarkOne.ok, true);
    assert.equal(uiMarkOne.statePayload.unreadLogsForOwner, 2);
    const logsAfterOne = uiMarkOne.statePayload.logs;
    assert.equal(logsAfterOne.find((x) => x.id === catLogA.id)?.readByOwner, true);
    assert.equal(logsAfterOne.find((x) => x.id === catLogB.id)?.readByOwner, false);
    assert.equal(logsAfterOne.find((x) => x.id === farmLogC.id)?.readByOwner, false);

    // 2b. QQ /农场 日志 未读 不清空未读，且展示 #编号
    const qqCtx = {
      sessionKey: 'qq:private:2032740452',
      kind: 'private',
      userId: '2032740452',
      isOwner: true,
      config: cfg,
      args: '日志 未读',
    };
    const rUnread = await ext.commands['/农场'](qqCtx);
    assert.equal(rUnread.handled, true);
    assert.match(rUnread.reply, new RegExp(`#${catLogB.seq}`));
    assert.match(rUnread.reply, new RegExp(`#${farmLogC.seq}`));
    assert.equal((await ext.actions.uiState.run({ config: cfg })).unreadLogsForOwner, 2);

    // 2c. QQ /农场 日志 已读 <编号> 只标选定编号
    const rReadOne = await ext.commands['/农场']({ ...qqCtx, args: `日志 已读 ${catLogB.seq}` });
    assert.equal(rReadOne.handled, true);
    assert.match(rReadOne.reply, /1 条标为主人已读/);
    assert.equal((await ext.actions.uiState.run({ config: cfg })).unreadLogsForOwner, 1);

    // 2d. QQ /农场 日志 已读 全部 清空剩余主人未读
    const rReadAll = await ext.commands['/农场']({ ...qqCtx, args: '日志 已读 全部' });
    assert.equal(rReadAll.handled, true);
    assert.equal((await ext.actions.uiState.run({ config: cfg })).unreadLogsForOwner, 0);

    // 3. 猫猫未读日志（#1 帮我看草莓, #2 记得补水, #5 farmLogC）
    //    用户只说「去看看日志并把第1条标已读」（未提农场二字）也应精准触发并保留未读等猫猫主动勾选
    const wakeLogRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: true,
      recentUserText: '去看看日志并把#1标已读',
    });
    assert.equal(wakeLogRes.skip, false);
    assert.equal(typeof wakeLogRes.extraPrompt, 'string');
    assert.ok(wakeLogRes.extraPrompt.length <= 495);
    assert.match(wakeLogRes.extraPrompt, /#1\(/);
    assert.match(wakeLogRes.extraPrompt, /\[农场操作:已读/);
    assert.equal((await ext.actions.uiState.run({ config: cfg })).unreadLogsForCat, 3);

    // 非主人/群聊禁止执行 onAfterReply
    const grpReply = await ext.hooks.onAfterReply({
      sessionKey: 'qq:group:123456',
      triggerIsOwner: false,
      triggerUserId: '123456',
      config: cfg,
      messages: ['[农场操作:已读]'],
    });
    assert.equal(grpReply.executedCount, 0);
    assert.equal((await ext.actions.uiState.run({ config: cfg })).unreadLogsForCat, 3);

    // 猫猫在回复里只勾选 #1 标已读并回一条留言
    const afterPartial = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: true,
      triggerUserId: '2032740452',
      config: cfg,
      messages: ['我看好第一条啦～\n[农场操作:已读 1]\n[农场操作:留言 晚上我来照看草莓]'],
    });
    assert.equal(afterPartial.executedCount, 2);
    assert.match(afterPartial.receiptText, /#1/);
    assert.equal((await ext.actions.uiState.run({ config: cfg })).unreadLogsForCat, 2);
    assert.match(sentTexts[sentTexts.length - 1] || '', /#1/);

    // 确认只生成了 1 条猫猫留言日志且带 ai-reply
    const uiAfterNote = await ext.actions.uiState.run({ config: cfg });
    const noteLogs = uiAfterNote.logs.filter((x) => x.summary.includes('晚上我来照看草莓'));
    assert.equal(noteLogs.length, 1);
    assert.equal(noteLogs[0].source, 'ai-reply');
    assert.equal(noteLogs[0].readByCat, true);
    assert.equal(noteLogs[0].readByOwner, false);

    // 猫猫全部标已读
    const afterAll = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: true,
      triggerUserId: '2032740452',
      config: cfg,
      messages: ['剩下的也全都读完啦！\n[农场操作:已读]'],
    });
    assert.equal(afterAll.executedCount, 1);
    assert.equal((await ext.actions.uiState.run({ config: cfg })).unreadLogsForCat, 0);

    // 新增一条主人留言，验证 actions.markLogsRead 也能单独由猫猫标已读
    await ext.actions.uiAction.run({ config: cfg, payload: { type: 'note', text: '再检查一次' } });
    assert.equal((await ext.actions.uiState.run({ config: cfg })).unreadLogsForCat, 1);
    const actMarkRes = await ext.actions.markLogsRead.run({ config: cfg, payload: { reader: 'cat' } });
    assert.equal(actMarkRes.ok, true);
    assert.equal(actMarkRes.unreadLogsForCat, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('共同日志按日期筛选、放宽 100 条上限与 /农场 日志 今天 / YYYY-MM-DD', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-farm-logs-date-'));
  const day1 = new Date('2026-12-23T12:00:00+08:00').getTime();
  const day2 = new Date('2026-12-24T12:00:00+08:00').getTime();
  const day3 = new Date('2026-12-25T12:00:00+08:00').getTime();
  const key1 = formatLocalDateKey(day1);
  const key2 = formatLocalDateKey(day2);
  const key3 = formatLocalDateKey(day3);

  try {
    const s = createInitialFarmState({ nowMs: day3 });
    for (let i = 1; i <= 70; i += 1) {
      appendFarmLog(s, {
        actor: 'owner',
        source: 'console',
        action: 'water',
        summary: `Day1 记录 ${i}`,
        nowMs: day1 + i * 1000,
      });
    }
    appendFarmLog(s, { actor: 'cat', source: 'ai-patrol', action: 'harvest', summary: 'Day2 收获草莓', nowMs: day2 });
    appendFarmLog(s, { actor: 'cat', source: 'ai-patrol', action: 'patrol', summary: 'Day3 晨间巡园', nowMs: day3 });

    // 验证 limit: 100 不再被 50 截断
    assert.equal(queryFarmLogs(s, { limit: 100 }).length, 72);
    assert.equal(queryFarmLogs(s, { date: key1, limit: 100 }).length, 70);
    assert.equal(queryFarmLogs(s, { date: key2, limit: 20 }).length, 1);
    assert.equal(queryFarmLogs(s, { date: key3, limit: 20 }).length, 1);

    const storage = createFarmStorage({ dataDir: tmpDir });
    storage.saveOwnerFarm(s);
    const handler = createFarmCommandHandler({ storage, nowFn: () => day3 });
    const ctx = {
      sessionKey: 'qq:private:123456',
      kind: 'private',
      userId: '123456',
      isOwner: true,
      config: { farmName: '日期筛选园' },
    };

    const todayRes = await handler.handleCommand({ ...ctx, args: '日志 今天' });
    assert.match(todayRes.reply, new RegExp(key3));
    assert.match(todayRes.reply, /Day3 晨间巡园/);
    assert.doesNotMatch(todayRes.reply, /Day2 收获草莓/);

    const day2Res = await handler.handleCommand({ ...ctx, args: `日志 ${key2}` });
    assert.match(day2Res.reply, new RegExp(key2));
    assert.match(day2Res.reply, /Day2 收获草莓/);
    assert.doesNotMatch(day2Res.reply, /Day3 晨间巡园/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
