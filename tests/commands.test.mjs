import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createCatFarmExtension } from '../index.mjs';
import { createFarmStorage } from '../src/storage.mjs';
import { createFarmCommandHandler } from '../src/commands/router.mjs';

test('全量 /农场 指令集成测试、OneBot 发图桩与原子双备份损坏恢复', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-farm-test-'));
  try {
    const storage = createFarmStorage({ dataDir: tmpDir });
    const sentPhotos = [];
    const handler = createFarmCommandHandler({
      storage,
      nowFn: () => new Date('2026-12-16T11:00:00+08:00').getTime(),
      sendPhotoImpl: async (payload) => {
        sentPhotos.push(payload);
        return { sent: true, messageId: 101 };
      },
    });

    const ownerQqCtx = {
      sessionKey: 'qq:private:123456',
      kind: 'private',
      userId: '123456',
      isOwner: true,
      config: { farmName: '测试猫窝', onebotHttpUrl: 'http://127.0.0.1:3000' },
    };

    // 1. 群聊 / 微信应 100% 静默忽略
    assert.equal((await handler.handleCommand({ sessionKey: 'qq:group:888', kind: 'group', isOwner: true, args: '' })).handled, false);
    assert.equal((await handler.handleCommand({ sessionKey: 'wechat:private:80001', kind: 'private', isOwner: true, args: '' })).handled, false);

    // 2. 主人发 /农场：直接出 PNG 并发送
    const resMain = await handler.handleCommand({ ...ownerQqCtx, args: '' });
    assert.equal(resMain.handled, true);
    assert.equal(resMain.photoSent, true);
    assert.equal(sentPhotos.length, 1);
    assert.deepEqual(sentPhotos[0].pngBuffer.subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    // 3. 改名 + 播种 + 切换自动打理
    const resRename = await handler.handleCommand({ ...ownerQqCtx, args: '改名 奶糖小农场' });
    assert.equal(resRename.photoSent, true);
    assert.match(sentPhotos[1].caption, /奶糖小农场/);

    const resPlant = await handler.handleCommand({ ...ownerQqCtx, args: '种 草莓 1,1' });
    assert.equal(resPlant.photoSent, true);

    const resAuto = await handler.handleCommand({ ...ownerQqCtx, args: '提醒 开' });
    assert.equal(resAuto.handled, true);
    assert.match(resAuto.reply, /ai-patrol/);

    // 4. 破坏主存档文件，测试自动从 owner.bak.json 回退恢复
    fs.writeFileSync(storage.savePath, '{BROKEN_JSON', 'utf8');
    const reloaded = storage.loadOwnerFarm();
    assert.equal(reloaded.loadedFrom, 'backup');
    assert.equal(reloaded.state.farmName, '奶糖小农场');

    // 5. 扩展主入口 hooks.onBeforeWake 验证
    const ext = createCatFarmExtension({ storageDir: tmpDir });
    const skipWechat = await ext.hooks.onBeforeWake({ sessionKey: 'wechat:private:80001', reason: 'cat-farm:patrol', config: { autoCareMode: 'ai-patrol' } });
    assert.equal(skipWechat.skip, true);
    const skipNormal = await ext.hooks.onBeforeWake({ sessionKey: 'qq:private:123456', reason: 'unread', config: {} });
    assert.equal(skipNormal.skip, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
