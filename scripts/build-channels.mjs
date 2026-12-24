#!/usr/bin/env node
// 《三回合》多渠道一键打包脚本：
// - dist/bilibili-toy/ + dist/three-rounds-bilibili-toy.zip（接入 2026-12-14 官方 Safe-Area SDK + 频控友好云存档）
// - dist/itch/ + dist/three-rounds-itch.zip（纯离线零外链 + 自动英文/中文切换 + PC 空格键盘支持）

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const SHARED_FILES = [
  'main.js',
  'cloud-progress.js',
  'pointer-coordinates.js',
  'douyin-interact-bridge-sdk.js',
];

const SHARED_DIRS = ['core', 'scenes', 'assets'];

function copyRecursive(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry === '.DS_Store') continue;
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function copyCommon(targetDir) {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });
  for (const f of SHARED_FILES) {
    copyRecursive(path.join(ROOT, f), path.join(targetDir, f));
  }
  for (const d of SHARED_DIRS) {
    copyRecursive(path.join(ROOT, d), path.join(targetDir, d));
  }
}

function makeZip(sourceDir, zipPath) {
  fs.rmSync(zipPath, { force: true });
  execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: sourceDir });
  return fs.statSync(zipPath).size;
}

const TOY_BRIDGE_JS = `/**
 * B 站 Toy Safe-Area & CloudStorage 桥接层（适配 2026-12-14 Safe-Area SDK 强制规范）
 * - 严格先判 isSupport + try/catch，PC/站外浏览器零报错
 * - 实时监听 toy.onContainerChange & toy.getContainerState，将刘海/底部手势安全区同步至 CSS 变量与画布布局
 * - 云存档仅在存档变更且满足冷却时提交，避免 307044 全玩家共享频控
 */
(function () {
  var CLOUD_KEY = 'three_rounds_archive_v1';
  var root = document.documentElement;
  var lastSavedPayload = '';
  var lastSaveAt = 0;

  function applySafeAreaState(state) {
    if (!state || typeof state !== 'object') return;
    var vp = state.viewport || {};
    var sa = state.safeArea || {};
    var vw = Number(vp.width) || window.innerWidth || 390;
    var vh = Number(vp.height) || window.innerHeight || 844;
    var top = Math.max(0, Number(sa.top) || 0);
    var right = Math.max(0, Number(sa.right) || 0);
    var bottom = Math.max(0, Number(sa.bottom) || 0);
    var left = Math.max(0, Number(sa.left) || 0);

    root.style.setProperty('--sa-top', top + 'px');
    root.style.setProperty('--sa-right', right + 'px');
    root.style.setProperty('--sa-bottom', bottom + 'px');
    root.style.setProperty('--sa-left', left + 'px');

    // 同步注入到游戏统一安全区快照（detail 模式全屏避让刘海与手势条）
    var padX = Math.max(12, Math.round(vw * 0.03));
    var padTop = Math.max(top + 12, Math.round(vh * 0.04));
    var padBottom = Math.max(bottom + 14, Math.round(vh * 0.04));
    window.__dyHostSnapshot = {
      safeArea: {
        left: Math.max(left + 8, padX),
        top: padTop,
        right: Math.min(vw - right - 8, vw - padX),
        bottom: Math.min(vh - padBottom, vh - 16),
      },
      avoidAreas: [],
    };
    window.dispatchEvent(new Event('resize'));
  }

  function safeCheckSupport(toy, method) {
    try {
      if (typeof toy.isSupport === 'function') {
        var res = toy.isSupport(method);
        if (typeof res === 'boolean') return Promise.resolve(res);
        if (res && typeof res.then === 'function') {
          return res.then(function (v) {
            return Boolean(v && (v === true || v.supported || v.isSupport));
          }).catch(function () { return false; });
        }
      }
      return Promise.resolve(typeof toy[method] === 'function');
    } catch (_) {
      return Promise.resolve(false);
    }
  }

  function initToyBridge() {
    var toy = window.toy;
    if (!toy) return;

    // 1. Safe-Area 容器状态适配（2026-12-14 硬规）
    safeCheckSupport(toy, 'onContainerChange').then(function (ok) {
      if (!ok || typeof toy.onContainerChange !== 'function') return;
      try {
        toy.onContainerChange(function (st) {
          applySafeAreaState(st);
        });
      } catch (_) {}
    });

    safeCheckSupport(toy, 'getContainerState').then(function (ok) {
      if (!ok || typeof toy.getContainerState !== 'function') return;
      try {
        var p = toy.getContainerState();
        if (p && typeof p.then === 'function') {
          p.then(applySafeAreaState).catch(function () {});
        }
      } catch (_) {}
    });

    // 2. 频控友好的 B 站 Toy 云存档桥接（避免 307044）
    if (window.dy) {
      safeCheckSupport(toy, 'getCloudStorage').then(function (ok) {
        if (!ok || typeof toy.getCloudStorage !== 'function') return;
        window.dy.loadArchive = async function () {
          try {
            var res = await toy.getCloudStorage({ key: CLOUD_KEY });
            var raw = typeof res === 'string' ? res : (res && (res.value || res.data || ''));
            if (!raw) return { ok: true, exist: false, data: '' };
            lastSavedPayload = String(raw);
            return { ok: true, exist: true, data: lastSavedPayload };
          } catch (_) {
            return { ok: true, exist: false, data: '' };
          }
        };
      });

      safeCheckSupport(toy, 'setCloudStorage').then(function (ok) {
        if (!ok || typeof toy.setCloudStorage !== 'function') return;
        window.dy.saveArchive = async function (text) {
          var payload = String(text || '');
          var now = Date.now();
          if (!payload || payload === lastSavedPayload || now - lastSaveAt < 4000) {
            return { ok: true };
          }
          try {
            lastSaveAt = now;
            await toy.setCloudStorage({ key: CLOUD_KEY, value: payload });
            lastSavedPayload = payload;
            return { ok: true };
          } catch (_) {
            return { ok: false };
          }
        };
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initToyBridge);
  } else {
    initToyBridge();
  }
})();
`;

const TOY_INDEX_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
  <title>三回合 · 活下来再说话</title>
  <script src="//s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js"></script>
  <style>
    :root {
      --sa-top: 0px;
      --sa-right: 0px;
      --sa-bottom: 0px;
      --sa-left: 0px;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #05060c;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      padding:
        max(env(safe-area-inset-top, 0px), var(--sa-top))
        max(env(safe-area-inset-right, 0px), var(--sa-right))
        max(env(safe-area-inset-bottom, 0px), var(--sa-bottom))
        max(env(safe-area-inset-left, 0px), var(--sa-left));
    }
    #game {
      position: fixed;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
    }
  </style>
</head>
<body>
  <canvas id="game"></canvas>
  <script src="./douyin-interact-bridge-sdk.js"></script>
  <script src="./toy-bridge.js"></script>
  <script type="module" src="./main.js"></script>
</body>
</html>
`;

const ITCH_INDEX_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
  <title>Three Rounds · 三回合</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #05060c;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    #game {
      display: block;
      width: 100%;
      height: 100%;
    }
  </style>
</head>
<body>
  <canvas id="game"></canvas>
  <script>window.__PAST_SELF_AUTO_LANG__ = true;</script>
  <script src="./douyin-interact-bridge-sdk.js"></script>
  <script type="module" src="./main.js"></script>
</body>
</html>
`;

fs.mkdirSync(DIST, { recursive: true });

// 1. 构建 B 站 Toy 包
const toyDir = path.join(DIST, 'bilibili-toy');
copyCommon(toyDir);
fs.writeFileSync(path.join(toyDir, 'toy-bridge.js'), TOY_BRIDGE_JS);
fs.writeFileSync(path.join(toyDir, 'index.html'), TOY_INDEX_HTML);
const toyZip = path.join(DIST, 'three-rounds-bilibili-toy.zip');
const toyZipBytes = makeZip(toyDir, toyZip);

// 2. 构建 itch.io 包
const itchDir = path.join(DIST, 'itch');
copyCommon(itchDir);
fs.writeFileSync(path.join(itchDir, 'index.html'), ITCH_INDEX_HTML);
const itchZip = path.join(DIST, 'three-rounds-itch.zip');
const itchZipBytes = makeZip(itchDir, itchZip);

console.log(
  JSON.stringify(
    {
      ok: true,
      bilibiliToy: {
        dir: toyDir,
        zip: toyZip,
        zipKB: +(toyZipBytes / 1024).toFixed(1),
        indexHtmlBytes: fs.statSync(path.join(toyDir, 'index.html')).size,
      },
      itch: {
        dir: itchDir,
        zip: itchZip,
        zipKB: +(itchZipBytes / 1024).toFixed(1),
        indexHtmlBytes: fs.statSync(path.join(itchDir, 'index.html')).size,
      },
    },
    null,
    2
  )
);
