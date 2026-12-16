/**
 * 将本地 hakimi-cat-farm 插件安装到 AGY哈基米控制台扩展目录
 * (~/.gemini/agy-hakimipara/extensions/cat-farm)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(__filename), '..');

function resolveHakimiDataDir() {
  const ptrFile = path.join(os.homedir(), '.gemini', 'agy-hakimipara-datadir.json');
  try {
    if (fs.existsSync(ptrFile)) {
      const parsed = JSON.parse(fs.readFileSync(ptrFile, 'utf8').replace(/^\uFEFF/, ''));
      if (parsed?.dataDir) return path.resolve(parsed.dataDir);
    }
  } catch {}
  return path.join(os.homedir(), '.gemini', 'agy-hakimipara');
}

const INCLUDE_ITEMS = [
  'extension.json',
  'package.json',
  'index.mjs',
  'README.md',
  'LICENSE',
  'src',
  'assets',
  'node_modules',
];

function copyRecursive(src, dst) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
      copyRecursive(path.join(src, ent.name), path.join(dst, ent.name));
    }
  } else if (st.isFile()) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    try {
      fs.copyFileSync(src, dst);
    } catch (err) {
      if (err?.code === 'EBUSY' && fs.existsSync(dst)) {
        return; // Windows 下正在运行的沙箱已锁定原生 .node 文件，依赖已就绪可直接保留
      }
      throw err;
    }
  }
}

const dataDir = resolveHakimiDataDir();
const targetDir = path.join(dataDir, 'extensions', 'cat-farm');

fs.mkdirSync(path.dirname(targetDir), { recursive: true });
for (const item of INCLUDE_ITEMS) {
  const srcPath = path.join(projectRoot, item);
  if (!fs.existsSync(srcPath)) continue;
  const dstPath = path.join(targetDir, item);
  if ((item === 'src' || item === 'assets') && fs.existsSync(dstPath)) {
    fs.rmSync(dstPath, { recursive: true, force: true });
  }
  copyRecursive(srcPath, dstPath);
}

console.log(`✅ 猫猫农场已安装至：${targetDir}`);

async function notifyConsoleReload(hakimiDataDir) {
  try {
    let consolePort = 3120;
    let consoleToken = '';
    const cfgPath = path.join(hakimiDataDir, 'config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
      const p = Number(cfg?.consolePort);
      if (Number.isInteger(p) && p > 0) consolePort = p;
      if (typeof cfg?.consoleToken === 'string') consoleToken = cfg.consoleToken.trim();
    }
    if (!consoleToken) {
      const tokPath = path.join(hakimiDataDir, 'state', 'console-token');
      if (fs.existsSync(tokPath)) consoleToken = fs.readFileSync(tokPath, 'utf8').trim();
    }
    const headers = { 'Content-Type': 'application/json' };
    if (consoleToken) headers['X-Console-Token'] = consoleToken;
    const res = await fetch(`http://127.0.0.1:${consolePort}/api/extensions/reload`, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      console.log(`🔄 已自动触发运行中的控制台热重载扩展目录 (127.0.0.1:${consolePort})，无需手动禁用启用！`);
    }
  } catch {
    // 控制台未运行时静默跳过
  }
}

await notifyConsoleReload(dataDir);
