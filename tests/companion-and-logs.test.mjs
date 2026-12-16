import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { classifySystemMood, nudgeSystemMood, readSystemMood } from '../src/companion-bridge.mjs';
import { buildCatCaption } from '../src/commands/persona.mjs';
import { createFarmCommandHandler } from '../src/commands/router.mjs';
import { addFarmNote, feedCatnip, harvestCrops } from '../src/engine/actions.mjs';
import { appendFarmLog, formatFarmLogsForCat, formatFarmLogsText, MAX_FARM_LOGS, queryFarmLogs } from '../src/engine/logs.mjs';
import { createInitialFarmState, normalizeFarmState } from '../src/engine/state.mjs';
import { buildFarmPosterSvg } from '../src/render/poster-svg.mjs';
import { createFarmStorage } from '../src/storage.mjs';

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
});
