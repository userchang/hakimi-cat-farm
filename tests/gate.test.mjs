import assert from 'node:assert/strict';
import test from 'node:test';
import { isOwnerQqPrivate } from '../src/commands/router.mjs';
import { extractQqPrivateUserId } from '../src/delivery/onebot-photo.mjs';

test('QQ 主人私聊硬隔离：拦截群聊、微信与非主人私聊', () => {
  // 群聊一律拦截
  assert.equal(isOwnerQqPrivate({ sessionKey: 'qq:group:123456', kind: 'group', isOwner: true }), false);
  assert.equal(isOwnerQqPrivate({ sessionKey: 'group:123456', kind: 'group', isOwner: false }), false);

  // 微信通道一律拦截（哪怕 isOwner 为 true）
  assert.equal(isOwnerQqPrivate({ sessionKey: 'wechat:private:800000001', kind: 'private', isOwner: true }), false);
  assert.equal(isOwnerQqPrivate({ sessionKey: 'private:800000001', incomingChannel: 'wechat', kind: 'private', isOwner: true }), false);
  assert.equal(isOwnerQqPrivate({ sessionKey: 'wechat:group:700000001', kind: 'group', isOwner: true }), false);

  // 非主人 QQ 私聊拦截
  assert.equal(isOwnerQqPrivate({ sessionKey: 'qq:private:999888', kind: 'private', isOwner: false }), false);

  // 仅主人 QQ 私聊放行
  const ok1 = isOwnerQqPrivate({ sessionKey: 'qq:private:10001', kind: 'private', isOwner: true });
  assert.equal(ok1.ok, true);
  assert.equal(ok1.isConsoleTest, false);

  const ok2 = isOwnerQqPrivate({ sessionKey: 'private:10001', kind: 'private', isOwner: true });
  assert.equal(ok2.ok, true);

  // 控制台无会话参数或 console:test 试跑放行，但携带 kind=group 的 console:test 拦截
  const testRun = isOwnerQqPrivate({});
  assert.equal(testRun.ok, true);
  assert.equal(testRun.isConsoleTest, true);

  const consoleTestRun = isOwnerQqPrivate({ sessionKey: 'console:test', userId: '0' });
  assert.equal(consoleTestRun.ok, true);
  assert.equal(consoleTestRun.isConsoleTest, true);

  assert.equal(isOwnerQqPrivate({ sessionKey: 'console:test', kind: 'group', isOwner: true }), false);
});

test('extractQqPrivateUserId 拒收微信会话键', () => {
  assert.equal(extractQqPrivateUserId('wechat:private:800000001', '800000001'), '');
  assert.equal(extractQqPrivateUserId('qq:private:123456789', ''), '123456789');
  assert.equal(extractQqPrivateUserId('private:987654321', ''), '987654321');
});
