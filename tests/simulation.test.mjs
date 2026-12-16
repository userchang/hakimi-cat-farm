import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialFarmState, countUnlockedTiles, normalizeFarmState, parseCoordInput } from '../src/engine/state.mjs';
import {
  buyPot,
  fertilizeTile,
  harvestCrops,
  manageCollection,
  placePot,
  plantCrop,
  renameFarm,
  unlockTile,
  upgradeFarm,
} from '../src/engine/actions.mjs';
import { calculateFarmRating, calculateLivePlantPrice, getQualityTier } from '../src/engine/scoring.mjs';
import { simulateFarmTo } from '../src/engine/simulation.mjs';

test('初始仅 2x2 已开垦，升级不自动扩地，须正交相邻逐格开垦至最多 4x5 (20格) 且支持 R行C列 解析', () => {
  const state = createInitialFarmState({ nowMs: 1_000_000 });
  assert.equal(Object.keys(state.tiles).length, 20);
  assert.ok(state.tiles['5,4'] && !state.tiles['5,4'].unlocked);
  assert.equal(countUnlockedTiles(state), 4);
  assert.equal(state.tiles['1,1'].unlocked, true);
  assert.equal(state.tiles['2,2'].unlocked, true);
  assert.equal(state.tiles['1,3'].unlocked, false);
  assert.equal(state.tiles['5,4'].unlocked, false);

  // 中文 R行C列 解析为 (col, row)
  assert.deepEqual(parseCoordInput('1行3列'), { x: 3, y: 1, key: '3,1' });
  assert.deepEqual(parseCoordInput('2行5列'), { x: 5, y: 2, key: '5,2' });
  assert.equal(parseCoordInput('5行6列'), null);

  // 未开垦直接种植失败
  const failPlant = plantCrop(state, 'catgrass', '1,3');
  assert.equal(failPlant.ok, false);

  // 不相邻跳格开垦失败
  state.coins = 10000;
  const failJump = unlockTile(state, '5,4');
  assert.equal(failJump.ok, false);

  // Lv.1 上限 8 格：开垦第 5~8 格成功，第 9 格被 Lv.1 上限拦截
  assert.equal(unlockTile(state, '1,3').ok, true);
  assert.equal(unlockTile(state, '2,3').ok, true);
  assert.equal(unlockTile(state, '3,1').ok, true);
  assert.equal(unlockTile(state, '3,2').ok, true);
  assert.equal(countUnlockedTiles(state), 8);
  const hitCap = unlockTile(state, '3,3');
  assert.equal(hitCap.ok, false);
  assert.match(hitCap.message, /最多开垦 8 格/);

  // 提升评级至 >= 100 后升级 Lv.2：升级本身不会自动增加格数！
  state.peakRating = 120;
  const upRes = upgradeFarm(state);
  assert.equal(upRes.ok, true);
  assert.equal(state.level, 2);
  assert.equal(countUnlockedTiles(state), 8);

  // 现在可以继续逐格开垦第 9 格及第 4 行 / 第 5 列等新格
  assert.equal(unlockTile(state, '3,3').ok, true);
  assert.equal(countUnlockedTiles(state), 9);

  // 验证旧 4x4 存档平滑迁移补全至 4x5 (20格)
  const legacySnap = structuredClone(state);
  for (const k of Object.keys(legacySnap.tiles)) {
    const [kx, ky] = k.split(',').map(Number);
    if (kx > 4 || ky > 4) delete legacySnap.tiles[k];
  }
  assert.equal(Object.keys(legacySnap.tiles).length, 16);
  const migrated = normalizeFarmState(legacySnap);
  assert.equal(Object.keys(migrated.tiles).length, 20);
  assert.equal(countUnlockedTiles(migrated), 9);
  assert.equal(migrated.tiles['5,4'].unlocked, false);
});

test('作物品质核心沉淀、缓时盆加成、施肥不加品质与温和不死株', () => {
  const start = new Date('2026-12-16T08:00:00+08:00').getTime();
  const state = createInitialFarmState({ nowMs: start });
  state.coins = 500;
  state.fertilizer = 5;

  plantCrop(state, 'strawberry', '1,1', start);
  buyPot(state, 'slow');
  placePot(state, 'slow', '1,1');

  // 模拟在黄金水分下经过白天 8 小时（fast2x 下等效更多白天或分步模拟）
  simulateFarmTo(state, start + 8 * 3600_000, { daylightMode: 'realtime' });
  const p = state.tiles['1,1'].plant;
  assert.equal(p.germinated, true);
  assert.ok(p.qualityScore > 40, `期望品质分上升 > 40，实际 ${p.qualityScore}`);

  // 施肥只推进生长时间，不增加自然小时和品质分
  const qBefore = p.qualityScore;
  const natBefore = p.naturalHours;
  fertilizeTile(state, '1,1', 2);
  assert.equal(p.qualityScore, qBefore);
  assert.equal(p.naturalHours, natBefore);

  // 温和模式：模拟 14 天不浇水，湿度耗尽但健康锁定在 10 打蔫休眠，绝不死株
  simulateFarmTo(state, start + 14 * 86_400_000, { daylightMode: 'realtime' });
  assert.ok(state.tiles['1,1'].plant !== null);
  assert.equal(state.tiles['1,1'].plant.health, 10);
  assert.equal(state.tiles['1,1'].plant.wilted, true);
  assert.ok(state.tiles['1,1'].plant.qualityScore >= 20);
});

test('品质星级倍率与防刷分评级、暂停锁零消耗', () => {
  const now = new Date('2026-12-16T10:00:00+08:00').getTime();
  const state = createInitialFarmState({ nowMs: now });
  plantCrop(state, 'strawberry', '1,1', now);
  const p = state.tiles['1,1'].plant;
  p.germinated = true;
  p.stage = 3;
  p.ageHours = 24;
  p.naturalHours = 24;
  p.qualityScore = 96; // 传世 5 星

  const tier = getQualityTier(p.qualityScore);
  assert.equal(tier.star, 5);
  assert.equal(tier.priceMult, 2.4);

  const liveEval = calculateLivePlantPrice(p);
  assert.equal(liveEval.sellable, true);
  assert.ok(liveEval.price > 50);

  const rating1 = calculateFarmRating(state).rating;
  // 种同种第 3 株应不再增加评级
  plantCrop(state, 'strawberry', '1,2', now);
  state.tiles['1,2'].plant.germinated = true;
  state.tiles['1,2'].plant.stage = 3;
  state.tiles['1,2'].plant.ageHours = 24;
  state.tiles['1,2'].plant.qualityScore = 96;
  const rating2 = calculateFarmRating(state).rating;
  assert.ok(rating2 > rating1);

  plantCrop(state, 'strawberry', '2,1', now);
  state.tiles['2,1'].plant.germinated = true;
  state.tiles['2,1'].plant.stage = 3;
  state.tiles['2,1'].plant.ageHours = 24;
  state.tiles['2,1'].plant.qualityScore = 96;
  const rating3 = calculateFarmRating(state).rating;
  assert.equal(rating3, rating2, '同种第 3 株起不加评级');

  // QQ农场规则：长期不收也不会坏掉，熟果保留在枝头，健康最低只降到 10 休眠
  state.tiles['1,1'].plant.harvestReadyRounds = 2;
  simulateFarmTo(state, now + 5 * 86_400_000, {});
  assert.ok(state.tiles['1,1'].plant.health >= 10);
  assert.ok(state.tiles['1,1'].plant.harvestReadyRounds >= 2);
});

test('自定义农场名清洗与多轮采收结算', () => {
  const state = createInitialFarmState({ nowMs: 1000 });
  const r = renameFarm(state, '  喵星人的<秘密>菜园  ');
  assert.equal(r.ok, true);
  assert.equal(state.farmName, '喵星人的秘密菜园');

  plantCrop(state, 'strawberry', '1,1', 1000);
  state.tiles['1,1'].plant.germinated = true;
  state.tiles['1,1'].plant.stage = 3;
  state.tiles['1,1'].plant.qualityScore = 85;
  state.tiles['1,1'].plant.harvestReadyRounds = 2;

  const h = harvestCrops(state, '');
  assert.equal(h.ok, true);
  assert.equal(state.tiles['1,1'].plant.harvestReadyRounds, 0);
  assert.equal(state.basket['strawberry::4'].count, 4);

  // 标本册收藏后放回农田：完整保留 germinated / germinateProgress（未萌发嫩芽不会异变成已萌发成年苗）
  plantCrop(state, 'catgrass', '1,2', 1000);
  assert.equal(state.tiles['1,2'].plant.germinated, false);
  const germProgBefore = state.tiles['1,2'].plant.germinateProgress;
  assert.equal(manageCollection(state, '收藏', '1,2').ok, true);
  assert.equal(state.collection[0].germinated, false);
  assert.equal(manageCollection(state, '放回', 1, '1,2').ok, true);
  assert.equal(state.tiles['1,2'].plant.germinated, false);
  assert.equal(state.tiles['1,2'].plant.germinateProgress, germProgBefore);
});
