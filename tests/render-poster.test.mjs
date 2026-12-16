import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialFarmState } from '../src/engine/state.mjs';
import { plantCrop, unlockTile } from '../src/engine/actions.mjs';
import { buildFarmPosterSvg } from '../src/render/poster-svg.mjs';
import { renderFarmPosterPng } from '../src/render/png-renderer.mjs';

test('SVG 转义与真实 PNG 农场海报生成', () => {
  const nowMs = new Date('2026-12-16T12:00:00+08:00').getTime();
  const state = createInitialFarmState({ farmName: '阿橘&花花<小院>', nowMs });
  state.coins = 300;
  unlockTile(state, '1,3');
  plantCrop(state, 'strawberry', '1,1', nowMs);
  state.tiles['1,1'].plant.germinated = true;
  state.tiles['1,1'].plant.stage = 3;
  state.tiles['1,1'].plant.qualityScore = 95;
  state.tiles['1,1'].plant.harvestReadyRounds = 1;

  const svg = buildFarmPosterSvg(state, { autoCareMode: 'off' }, nowMs);
  assert.match(svg, /阿橘&amp;花花小院|阿橘&amp;花花/);
  assert.doesNotMatch(svg, /<小院>/);

  const out = renderFarmPosterPng(state, { autoCareMode: 'off' }, nowMs);
  assert.equal(Buffer.isBuffer(out.pngBuffer), true);
  assert.ok(out.pngBuffer.length > 10_000, 'PNG 体积应正常大于 10KB');
  assert.deepEqual(out.pngBuffer.subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
});
