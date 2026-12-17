import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCatFarmExtension } from '../index.mjs';
import {
  parseAiFarmDirectives,
  parseAiPurchaseDirectives,
  parseNaturalFarmCommand,
} from '../src/commands/natural-language.mjs';
import { createFarmCommandHandler } from '../src/commands/router.mjs';
import { buyShopItem, formatShopText } from '../src/engine/actions.mjs';
import { createInitialFarmState } from '../src/engine/state.mjs';
import { isResvgAvailable, renderFarmPosterPng } from '../src/render/png-renderer.mjs';
import { createFarmStorage } from '../src/storage.mjs';

test('商店文本与 /农场 买 统一购买指令（种子/花盆/设施）', async () => {
  const initState = createInitialFarmState({ nowMs: 1_000_000 });
  const shopStr = formatShopText(initState);
  assert.match(shopStr, /🌱 种子与作物/);
  assert.match(shopStr, /🪴 功能与装饰花盆/);
  assert.match(shopStr, /🛠️ 农场设施/);
  assert.match(shopStr, /草莓/);
  assert.match(shopStr, /素陶盆/);
  assert.match(shopStr, /堆肥桶/);
  assert.match(shopStr, /\/农场 买 <物品> \[数量\]/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-shop-cmd-'));
  try {
    const storage = createFarmStorage({ dataDir: tmpDir });
    const handler = createFarmCommandHandler({ storage, nowFn: () => 1_000_000 });
    const ownerCtx = {
      sessionKey: 'qq:private:10001',
      kind: 'private',
      userId: '10001',
      isOwner: true,
      config: { farmName: '商店测试园' },
    };

    // 1. /农场 买 无参展示商店
    const showRes = await handler.handleCommand({ ...ownerCtx, args: '买' });
    assert.equal(showRes.handled, true);
    assert.match(showRes.reply, /猫猫货摊/);

    // 2. 给足猫币并升至 Lv.2
    const loaded = storage.loadOwnerFarm({ nowMs: 1_000_000 });
    loaded.state.coins = 500;
    loaded.state.level = 2;
    storage.saveOwnerFarm(loaded.state);

    // 3. /农场 买 草莓 2 (8*2=16)
    const buy1 = await handler.handleCommand({ ...ownerCtx, args: '买 草莓 2' });
    assert.equal(buy1.handled, true);
    assert.match(buy1.reply, /购入 2 包「草莓」/);

    // 4. /农场 买 草莓种子 两包 (8*2=16)
    const buy2 = await handler.handleCommand({ ...ownerCtx, args: '买 草莓种子 两包' });
    assert.equal(buy2.handled, true);
    assert.match(buy2.reply, /购入 2 包「草莓」/);

    // 5. /农场 买 素陶盆 (24) 与 /农场 买盆 素陶盆 2 (48)
    const buy3 = await handler.handleCommand({ ...ownerCtx, args: '买 素陶盆' });
    assert.match(buy3.reply, /购入「素陶盆」/);
    const buy4 = await handler.handleCommand({ ...ownerCtx, args: '买盆 素陶盆 2' });
    assert.match(buy4.reply, /购入 2 只「素陶盆」/);

    // 6. Lv.2 /农场 买 堆肥桶 (50)
    const buy5 = await handler.handleCommand({ ...ownerCtx, args: '买 堆肥桶' });
    assert.match(buy5.reply, /建造并启用了「堆肥桶」/);

    const finalState = storage.loadOwnerFarm({ nowMs: 1_000_000 }).state;
    assert.equal(finalState.seedPacks.strawberry, 6);
    assert.equal(finalState.potInventory.clay, 3);
    assert.equal(finalState.facilities.compost_bin.built, true);
    assert.equal(finalState.coins, 500 - 16 - 16 - 24 - 48 - 50);

    // 7. 未知物品直接报错提示
    const badRes = buyShopItem(finalState, '不存在的神器');
    assert.equal(badRes.ok, false);
    assert.match(badRes.message, /未在农场商店找到/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('自然语言商店/直购识别与现实购物/推荐/多件防误拦截', () => {
  // 直接看商店
  assert.deepEqual(parseNaturalFarmCommand('看看农场商店', '草莓小院'), { type: 'command', args: '商店' });
  assert.deepEqual(parseNaturalFarmCommand('打开菜园货摊', '草莓小院'), { type: 'command', args: '商店' });

  // 直接买单件
  assert.deepEqual(parseNaturalFarmCommand('帮我买两包草莓种子', '草莓小院'), { type: 'command', args: '买种 草莓 2' });
  assert.deepEqual(parseNaturalFarmCommand('帮我买一个素陶盆', '草莓小院'), { type: 'command', args: '买盆 素陶盆' });
  assert.deepEqual(parseNaturalFarmCommand('在农场买3个蓄露盆', '草莓小院'), { type: 'command', args: '买盆 蓄露盆 3' });
  assert.deepEqual(parseNaturalFarmCommand('给菜园建一个堆肥桶', '草莓小院'), { type: 'command', args: '设施 建 堆肥桶' });
  assert.deepEqual(parseNaturalFarmCommand('在1行2列建遮阴棚', '草莓小院'), { type: 'command', args: '设施 建 遮阴棚 1行2列' });

  // 防误拦截：现实购物、推荐/疑问、多件连买都必须返回 null 交还给基米对话
  assert.equal(parseNaturalFarmCommand('去买草莓吃', '草莓小院'), null);
  assert.equal(parseNaturalFarmCommand('今天顺路买点西瓜回家', '草莓小院'), null);
  assert.equal(parseNaturalFarmCommand('你觉得农场商店买什么好？', '草莓小院'), null);
  assert.equal(parseNaturalFarmCommand('帮我推荐一下买哪个花盆划算', '草莓小院'), null);
  assert.equal(parseNaturalFarmCommand('帮我买两包草莓和素陶盆', '草莓小院'), null);
  assert.equal(parseNaturalFarmCommand('农场商店现在有什么种子吗', '草莓小院'), null);
});

test('onBeforeWake 商店上下文注入、Lv.1/Lv.4 字符上限控制与多轮续接', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-wake-shop-'));
  let fakeNow = new Date('2026-12-17T12:00:00+08:00').getTime();
  try {
    const ext = createCatFarmExtension({ storageDir: tmpDir, nowFn: () => fakeNow });
    const cfg = { farmName: '超级无敌测试向阳猫猫大菜园' };

    // 1. Lv.1 询问商店推荐
    const lv1Res = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: true,
      recentUserText: '农场商店现在有什么可以买？推荐买什么种子',
    });
    assert.equal(lv1Res.skip, false);
    assert.equal(typeof lv1Res.extraPrompt, 'string');
    assert.ok(lv1Res.extraPrompt.length <= 495, `Lv.1 extraPrompt 超长: ${lv1Res.extraPrompt.length}`);
    assert.match(lv1Res.extraPrompt, /猫币/);
    assert.match(lv1Res.extraPrompt, /草莓8/);
    assert.match(lv1Res.extraPrompt, /素陶盆24/);
    assert.match(lv1Res.extraPrompt, /严禁调生图冒充农场拍照/);
    assert.match(lv1Res.extraPrompt, /\[农场操作:买种 作物 数量\]/);

    // 2. 多轮续接：5 分钟内同一私聊发「那就帮我买两包吧」仍能收到商店上下文
    fakeNow += 60_000;
    const followupRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: true,
      recentUserText: '那就帮我买两包吧',
    });
    assert.equal(typeof followupRes.extraPrompt, 'string');
    assert.match(followupRes.extraPrompt, /\[农场操作:买种 作物 数量\]/);

    // 超过 5 分钟 TTL 后不再误触发纯口语续接
    fakeNow += 6 * 60_000;
    const expiredRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: true,
      recentUserText: '那就帮我买两包吧',
    });
    assert.equal(expiredRes.extraPrompt, undefined);

    // 3. Lv.4 全解锁（14作物 + 9花盆 + 4设施）仍必须 <= 495 且保留尾部指令
    const storage = createFarmStorage({ dataDir: tmpDir });
    const st = storage.loadOwnerFarm({ farmNameFallback: cfg.farmName, nowMs: fakeNow }).state;
    st.level = 4;
    st.coins = 9999;
    storage.saveOwnerFarm(st);

    const lv4Res = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:2032740452',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: true,
      recentUserText: '看看现在农场商店全部能买的东西和价格',
    });
    assert.equal(typeof lv4Res.extraPrompt, 'string');
    assert.ok(lv4Res.extraPrompt.length <= 495, `Lv.4 extraPrompt 超长: ${lv4Res.extraPrompt.length}`);
    assert.match(lv4Res.extraPrompt, /星空铃兰14/);
    assert.match(lv4Res.extraPrompt, /留景盆120/);
    assert.match(lv4Res.extraPrompt, /育苗灯120/);
    assert.ok(lv4Res.extraPrompt.endsWith('勿只口头答应)。'));

    // 4. 群聊 / 微信 / 非主人私聊绝不注入
    const grpRes = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:group:999',
      reason: 'qq:new_messages',
      config: cfg,
      isOwnerSession: false,
      recentUserText: '农场商店有什么种子',
    });
    assert.equal(grpRes.extraPrompt, undefined);

    const wxRes = await ext.hooks.onBeforeWake({
      sessionKey: 'wechat:private:wx_1',
      reason: 'wechat:new_messages',
      config: cfg,
      isOwnerSession: true,
      recentUserText: '农场商店有什么种子',
    });
    assert.equal(wxRes.extraPrompt, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseAiPurchaseDirectives 与 onAfterReply 基米代购闭环、余额不足、占位符过滤及隔离', async () => {
  // 占位符与教学示例必须过滤
  const parsed = parseAiPurchaseDirectives([
    '你可以这样写：[农场购买:买种 作物 数量]',
    '示例：[农场购买:买种 草莓 2]',
    '好呀主人，这就帮你下单！\n[农场购买:买种 草莓 2]\n[农场购买:买盆 素陶盆]',
  ]);
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0], {
    kind: 'buy_seed',
    item: '草莓',
    count: 2,
    coord: '',
    raw: '[农场购买:买种 草莓 2]',
  });
  assert.deepEqual(parsed[1], {
    kind: 'buy_pot',
    item: '素陶盆',
    count: 1,
    coord: '',
    raw: '[农场购买:买盆 素陶盆]',
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-after-reply-'));
  const sentTexts = [];
  const fakeFetch = async (url, init) => {
    sentTexts.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      json: async () => ({ status: 'ok', retcode: 0, data: { message_id: 202 } }),
    };
  };

  try {
    const nowMs = new Date('2026-12-17T14:00:00+08:00').getTime();
    const ext = createCatFarmExtension({
      storageDir: tmpDir,
      nowFn: () => nowMs,
      fetchImpl: fakeFetch,
    });
    const cfg = { farmName: '代购测试园', onebotHttpUrl: 'http://127.0.0.1:3000' };
    await ext.hooks.onConfigChange({ config: cfg });

    // 给初始存档充点猫币（初始是 80，再加到 100）
    const storage = createFarmStorage({ dataDir: tmpDir });
    const stInit = storage.loadOwnerFarm({ farmNameFallback: cfg.farmName, nowMs }).state;
    stInit.coins = 100;
    storage.saveOwnerFarm(stInit);

    // 1. 群聊 / 微信 / 非主人绝不执行
    const grpIgnore = await ext.hooks.onAfterReply({
      sessionKey: 'qq:group:123456',
      triggerIsOwner: true,
      messages: ['[农场购买:买种 草莓 2]'],
      config: cfg,
    });
    assert.equal(grpIgnore.executedCount, 0);

    const nonOwnerIgnore = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: false,
      messages: ['[农场购买:买种 草莓 2]'],
      config: cfg,
    });
    assert.equal(nonOwnerIgnore.executedCount, 0);

    const wxIgnore = await ext.hooks.onAfterReply({
      sessionKey: 'wechat:private:wx1',
      triggerIsOwner: true,
      messages: ['[农场购买:买种 草莓 2]'],
      config: cfg,
    });
    assert.equal(wxIgnore.executedCount, 0);

    // 2. 主人 QQ 私聊正常代购：2包草莓(16) + 1只素陶盆(24) = 40，剩余 60
    const buyRes = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: true,
      triggerUserId: '2032740452',
      messages: ['好呀，已经帮主人把两包草莓种子和一只素陶盆买好啦~\n[农场购买:买种 草莓 2]\n[农场购买:买盆 素陶盆]'],
      config: cfg,
    });
    assert.equal(buyRes.executedCount, 2);
    assert.equal(buyRes.changedCount, 2);
    assert.equal(buyRes.receiptSent, true);
    assert.equal(sentTexts.length, 1);
    assert.match(sentTexts[0].body.message[0].data.text, /猫猫农场操作回执/);
    assert.match(sentTexts[0].body.message[0].data.text, /当前剩余猫币：60/);

    const stAfter = await ext.actions.uiState.run({ config: cfg });
    assert.equal(stAfter.state.coins, 60);
    assert.equal(stAfter.state.seedPacks.strawberry, 4);
    assert.equal(stAfter.state.potInventory.clay, 1);
    assert.equal(stAfter.logs[0].actor, 'cat');
    assert.equal(stAfter.logs[0].source, 'ai-reply');
    assert.match(stAfter.logs[0].actionTag, /购买/);

    // 3. 余额不足时返回失败回执且不扣负
    const failRes = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:2032740452',
      triggerIsOwner: true,
      messages: ['[农场购买:买盆 蓄露盆]'], // 80 币 > 剩余 60 币
      config: cfg,
    });
    assert.equal(failRes.executedCount, 1);
    assert.equal(failRes.changedCount, 0);
    assert.equal(failRes.results[0].ok, false);
    assert.match(failRes.receiptText, /⚠️/);
    assert.match(failRes.receiptText, /需要 80 猫币/);

    // 4. actions.shopInfo 与 actions.buyItem
    const shopAction = await ext.actions.shopInfo.run({ config: cfg });
    assert.equal(shopAction.ok, true);
    assert.equal(shopAction.catalog.coins, 60);
    assert.ok(shopAction.catalog.crops.length >= 14);

    const buyAction = await ext.actions.buyItem.run({
      config: cfg,
      payload: { item: '猫草', count: 2, actor: 'cat' },
    });
    assert.equal(buyAction.ok, true);
    assert.equal(buyAction.changed, true);
    assert.equal(buyAction.coins, 52);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('内置 WASM 离线 PNG 渲染、改名防覆盖、与全操作 [农场操作:...] 拍照/播种闭环', async () => {
  // 1. 验证内置 @resvg/resvg-wasm 无需任何原生 .node 即可离线输出高清 960x760 PNG
  assert.equal(isResvgAvailable(), true);
  const nowMs = new Date('2026-12-17T15:00:00+08:00').getTime();
  const wasmState = createInitialFarmState({ farmName: 'WASM渲染花园', nowMs });
  const wasmRendered = renderFarmPosterPng(wasmState, {}, nowMs, { preferBackend: 'wasm' });
  assert.equal(wasmRendered.backend, 'wasm');
  assert.equal(wasmRendered.width, 960);
  assert.equal(wasmRendered.height, 760);
  assert.deepEqual(wasmRendered.pngBuffer.subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  assert.ok(wasmRendered.pngBuffer.length > 10_000);

  // 2. 验证自定义农场名在插件升级/配置触发时绝不被覆盖
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-v121-full-'));
  const sentPayloads = [];
  const fakeFetch = async (url, init) => {
    sentPayloads.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      json: async () => ({ status: 'ok', retcode: 0, data: { message_id: 303 } }),
    };
  };

  try {
    let fakeNow = nowMs;
    const ext = createCatFarmExtension({
      storageDir: tmpDir,
      nowFn: () => fakeNow,
      fetchImpl: fakeFetch,
    });

    // 先通过 /农场 改名 修改名称
    await ext.commands['/农场']({
      sessionKey: 'qq:private:10001',
      kind: 'private',
      userId: '10001',
      isOwner: true,
      args: '改名 小橘的向日葵秘密基地',
      config: {},
    });

    // 模拟更新后配置下发空 farmName 或旧默认名「哈基米的向阳小菜园」
    await ext.hooks.onConfigChange({ config: { farmName: '', patrolTimes: '09:00,19:00' } });
    await ext.hooks.onConfigChange({ config: { farmName: '哈基米的向阳小菜园', patrolTimes: '10:00,20:00' } });
    const stAfterDefaultCfg = await ext.actions.uiState.run({ config: {} });
    assert.equal(stAfterDefaultCfg.state.farmName, '小橘的向日葵秘密基地');

    // 显式在插件设置填入新名字，才会更新；随后改其他配置也不会回滚
    await ext.hooks.onConfigChange({ config: { farmName: '新设置名字', patrolTimes: '08:00' } });
    assert.equal((await ext.actions.uiState.run({ config: {} })).state.farmName, '新设置名字');
    await ext.actions.uiAction.run({ config: {}, payload: { type: 'rename', name: '最终工作台改名' } });
    await ext.hooks.onConfigChange({ config: { farmName: '新设置名字', patrolTimes: '09:30' } });
    assert.equal((await ext.actions.uiState.run({ config: {} })).state.farmName, '最终工作台改名');

    // 3. 验证 onBeforeWake 常规/拍照/播种场景携带严禁生图红线、空地与种子包，及 5 分钟续接
    const wakePlant = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:10001',
      reason: 'qq:new_messages',
      config: {},
      isOwnerSession: true,
      recentUserText: '帮我看看最终工作台改名现在空地和种子，想种点草莓',
    });
    assert.equal(typeof wakePlant.extraPrompt, 'string');
    assert.ok(wakePlant.extraPrompt.length <= 420);
    assert.match(wakePlant.extraPrompt, /严禁调生图冒充农场拍照/);
    assert.match(wakePlant.extraPrompt, /空地:1,1/);
    assert.match(wakePlant.extraPrompt, /种子包:.*草莓2/);
    assert.match(wakePlant.extraPrompt, /\[农场操作:拍照\]/);
    assert.match(wakePlant.extraPrompt, /\[农场操作:种 作物 \[坐标\]\]/);

    // 5 分钟内续发口语化拍照请求仍可命中
    fakeNow += 120_000;
    const wakePhotoFollowup = await ext.hooks.onBeforeWake({
      sessionKey: 'qq:private:10001',
      reason: 'qq:new_messages',
      config: {},
      isOwnerSession: true,
      recentUserText: '那就帮我拍张照吧',
    });
    assert.equal(typeof wakePhotoFollowup.extraPrompt, 'string');
    assert.match(wakePhotoFollowup.extraPrompt, /\[农场操作:拍照\]/);

    // 4. 验证 parseAiFarmDirectives 覆盖播种/拍照/浇水/收获/商店与占位符过滤
    const parsedOps = parseAiFarmDirectives([
      '格式：[农场操作:种 作物 [坐标]]',
      '帮主人种下草莓并拍照哦~\n[农场操作:种 草莓 1,2]\n[农场操作:种 1行2列 猫草]\n[农场操作:拍照]',
    ]);
    assert.equal(parsedOps.length, 3);
    assert.deepEqual(parsedOps[0], { kind: 'plant', item: '草莓', coord: '1,2', raw: '[农场操作:种 草莓 1,2]' });
    assert.deepEqual(parsedOps[1], { kind: 'plant', item: '猫草', coord: '1行2列', raw: '[农场操作:种 1行2列 猫草]' });
    assert.deepEqual(parsedOps[2], { kind: 'photo', raw: '[农场操作:拍照]' });

    // 5. 验证 onAfterReply 真正执行猫猫播种 + 实拍发图到 OneBot
    const cfgOnebot = { onebotHttpUrl: 'http://127.0.0.1:3000' };
    const replyRes = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:10001',
      triggerIsOwner: true,
      triggerUserId: '10001',
      messages: ['好呀，已经帮你在2行1列种下草莓、1行2列种下猫草并拍好最新照片啦！\n[农场操作:种 草莓 1,2]\n[农场操作:种 1行2列 猫草]\n[农场操作:拍照]'],
      config: cfgOnebot,
    });
    assert.equal(replyRes.executedCount, 3);
    assert.equal(replyRes.changedCount, 2);
    assert.equal(replyRes.photoSent, true);
    assert.equal(sentPayloads.length, 1);
    assert.equal(sentPayloads[0].body.message[0].type, 'image');
    assert.match(sentPayloads[0].body.message[0].data.file, /^base64:\/\//);

    const stAfterPlant = await ext.actions.uiState.run({ config: {} });
    assert.equal(stAfterPlant.state.tiles['1,2'].plant.cropId, 'strawberry');
    assert.equal(stAfterPlant.state.tiles['2,1'].plant.cropId, 'catgrass');
    assert.equal(stAfterPlant.state.seedPacks.strawberry, 1);
    assert.equal(stAfterPlant.state.seedPacks.catgrass, 2);
    assert.equal(stAfterPlant.logs[0].actor, 'cat');
    assert.equal(stAfterPlant.logs[0].source, 'ai-reply');
    assert.equal(stAfterPlant.logs[0].action, 'plant');

    // 6. 验证单独 [农场操作:拍照] 同样直接发实拍 PNG
    const photoOnlyRes = await ext.hooks.onAfterReply({
      sessionKey: 'qq:private:10001',
      triggerIsOwner: true,
      triggerUserId: '10001',
      messages: ['拍好啦~\n[农场操作:拍照]'],
      config: cfgOnebot,
    });
    assert.equal(photoOnlyRes.executedCount, 1);
    assert.equal(photoOnlyRes.photoSent, true);
    assert.equal(sentPayloads.length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
