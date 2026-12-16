import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialFarmState } from '../src/engine/state.mjs';
import { canTriggerAiPatrol, plantCrop, recordAiPatrolWake } from '../src/engine/actions.mjs';
import { simulateFarmTo } from '../src/engine/simulation.mjs';

test('默认 off 与旧版 rule-0token 兼容映射均不触发 AI 唤醒且不自动代收代浇', () => {
  const start = new Date('2026-12-16T08:00:00+08:00').getTime();
  const state = createInitialFarmState({ nowMs: start });
  plantCrop(state, 'strawberry', '1,1', start);
  state.tiles['1,1'].moisture = 20; // 偏干
  state.tiles['1,1'].plant.germinated = true;
  state.tiles['1,1'].plant.stage = 3;
  state.tiles['1,1'].plant.harvestReadyRounds = 2;

  assert.equal(canTriggerAiPatrol(state, { autoCareMode: 'off' }, start).allowed, false);
  assert.equal(canTriggerAiPatrol(state, { autoCareMode: 'rule-0token' }, start).allowed, false);

  simulateFarmTo(state, start + 7 * 3600_000, { autoCareMode: 'off' });
  assert.ok(state.tiles['1,1'].moisture <= 20, '不应自动代浇水');
  assert.equal(state.tiles['1,1'].plant.harvestReadyRounds, 2, '留着不收的熟果应稳妥留在枝头等待主人亲手采收');
  assert.equal(Object.keys(state.basket).length, 0, '不应自动代收果实');
});

test('ai-patrol 模式严格受允许时间段、最小间隔和每日次数上限约束', () => {
  const morning = new Date('2026-12-16T10:00:00+08:00').getTime();
  const midnight = new Date('2026-12-16T23:30:00+08:00').getTime();
  const state = createInitialFarmState({ nowMs: morning });
  plantCrop(state, 'strawberry', '1,1', morning);
  state.tiles['1,1'].moisture = 15; // 有待办偏干

  const cfg = { autoCareMode: 'ai-patrol', aiPatrolMaxPerDay: 1, aiPatrolHours: '09:00-22:00' };

  // 深夜禁止唤醒
  assert.equal(canTriggerAiPatrol(state, cfg, midnight).allowed, false);

  // 白天有待办且未超上限 -> 允许 1 次
  const first = canTriggerAiPatrol(state, cfg, morning);
  assert.equal(first.allowed, true);
  recordAiPatrolWake(state, morning);

  // 同一天再次请求 -> 达每日上限拦截
  const second = canTriggerAiPatrol(state, cfg, morning + 7 * 3600_000);
  assert.equal(second.allowed, false);
  assert.match(second.reason, /上限/);
});
