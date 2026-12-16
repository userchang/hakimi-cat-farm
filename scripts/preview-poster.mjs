/**
 * 生成一张多状态演示农场实拍 PNG 供视觉验收 (scripts/preview-poster.mjs)
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInitialFarmState } from '../src/engine/state.mjs';
import { plantCrop, buyPot, placePot, unlockTile, setIrrigation } from '../src/engine/actions.mjs';
import { renderFarmPosterPng } from '../src/render/png-renderer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const nowMs = new Date('2026-12-16T11:30:00+08:00').getTime();
const state = createInitialFarmState({ farmName: '橘团子的向阳草莓园', nowMs });
state.level = 2;
state.coins = 580;
state.fertilizer = 4;

// 逐格开垦第 5、6、7 格
unlockTile(state, '1,3');
unlockTile(state, '3,1');
unlockTile(state, '2,3');

// 种上不同阶段和星级的作物
plantCrop(state, 'strawberry', '1,1', nowMs);
state.tiles['1,1'].plant.germinated = true;
state.tiles['1,1'].plant.stage = 3;
state.tiles['1,1'].plant.qualityScore = 95;
state.tiles['1,1'].plant.harvestReadyRounds = 2;
state.tiles['1,1'].plant.ageHours = 30;
state.tiles['1,1'].plant.naturalHours = 24;

plantCrop(state, 'daisy', '1,2', nowMs);
state.tiles['1,2'].plant.germinated = true;
state.tiles['1,2'].plant.stage = 3;
state.tiles['1,2'].plant.qualityScore = 84;
state.tiles['1,2'].plant.ageHours = 24;

plantCrop(state, 'catnip', '2,1', nowMs);
state.tiles['2,1'].plant.germinated = true;
state.tiles['2,1'].plant.stage = 2;
state.tiles['2,1'].plant.qualityScore = 68;
state.tiles['2,1'].moisture = 24; // 偏干状态

plantCrop(state, 'sunflower', '2,2', nowMs);
state.tiles['2,2'].plant.germinated = true;
state.tiles['2,2'].plant.stage = 3;
state.tiles['2,2'].plant.qualityScore = 55;
state.tiles['2,2'].leaves = 5;

buyPot(state, 'slow');
placePot(state, 'slow', '1,1');
setIrrigation(state, '1,1', '60');

plantCrop(state, 'tomato', '1,3', nowMs);
state.tiles['1,3'].plant.germinated = true;
state.tiles['1,3'].plant.stage = 1;
state.tiles['1,3'].plant.qualityScore = 48;

const out = renderFarmPosterPng(state, { autoCareMode: 'off', daylightMode: 'realtime' }, nowMs, {
  saveToDir: path.join(rootDir, '.preview'),
});
console.log(`PREVIEW_PNG=${out.savedPath} (${out.pngBuffer.length} bytes)`);
