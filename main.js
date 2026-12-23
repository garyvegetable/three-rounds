// 《三回合》抖音小站主入口（唯一生命周期 + 安全区 + deferFeedReady + 云档 + Feed/详情无缝切换）

import { pointerToCanvasUV } from './pointer-coordinates.js';
import { createCloudStore } from './cloud-progress.js';
import { createGameState } from './core/engine.js';
import { DESIGN_W, DESIGN_H, createFxState, computeSafeDesignBox } from './core/renderer.js';
import { setAudioPaused } from './core/audio.js';
import { createFeedScene } from './scenes/feed.js';

const ready = typeof dy !== 'undefined' && dy.deferFeedReady ? dy.deferFeedReady() : () => {};
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const cloud = createCloudStore();
const shared = {
  state: createGameState({ mode: 'endless' }),
  fx: createFxState(),
  cloud,
};

let wantedScene = 'feed';
let visible = true;
const feedScene = createFeedScene(shared);
let detailScene = null;
let detailLoading = null;
let activeScene = null;

let dpr = 1;
let scale = 1;
let ox = 0;
let oy = 0;
let viewportW = 390;
let viewportH = 844;
let safeSnapshot = typeof dy !== 'undefined' && dy.getSafeArea ? dy.getSafeArea() : null;
let readyFired = false;
let rafId = null;
let lastFrameTime = performance.now();

void cloud.load();

function applyCanvasMetrics() {
  viewportW = Math.max(1, window.innerWidth || 390);
  viewportH = Math.max(1, window.innerHeight || 844);
  dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const pixelW = Math.round(viewportW * dpr);
  const pixelH = Math.round(viewportH * dpr);
  if (canvas.width !== pixelW) canvas.width = pixelW;
  if (canvas.height !== pixelH) canvas.height = pixelH;

  scale = Math.min(canvas.width / DESIGN_W, canvas.height / DESIGN_H);
  ox = (canvas.width - DESIGN_W * scale) * 0.5;
  oy = (canvas.height - DESIGN_H * scale) * 0.5;
}

function relayoutActive() {
  applyCanvasMetrics();
  if (!activeScene) return;
  const isDetail = activeScene.name === 'detail';
  const safeBox = computeSafeDesignBox(
    viewportW,
    viewportH,
    dpr,
    scale,
    ox,
    oy,
    safeSnapshot,
    isDetail
  );
  activeScene.onLayout(safeBox);
}

function drawCurrentFrame() {
  if (!activeScene) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#05060c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.setTransform(scale, 0, 0, scale, ox, oy);
  activeScene.render(ctx);

  if (!readyFired && activeScene.playable()) {
    readyFired = true;
    ready();
    // 首屏就绪后静默预热详情页场景模块，切入详情 0 延迟
    if (!detailScene && !detailLoading) {
      detailLoading = import('./scenes/detail.js')
        .then(({ createDetailScene }) => {
          detailScene = createDetailScene(shared);
          if (visible && wantedScene === 'detail') {
            mountScene(detailScene);
          }
        })
        .catch((err) => console.error('[main] detail preload failed:', err))
        .finally(() => {
          detailLoading = null;
        });
    }
  }
}

function tick(now) {
  rafId = null;
  if (!visible || !activeScene) return;
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;
  activeScene.update(dt);
  drawCurrentFrame();
  rafId = requestAnimationFrame(tick);
}

function startLoop() {
  if (!visible || !activeScene) return;
  if (rafId !== null) return;
  lastFrameTime = performance.now();
  drawCurrentFrame();
  rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function mountScene(nextScene) {
  if (activeScene !== nextScene) {
    activeScene?.cancel();
    activeScene = nextScene;
  }
  relayoutActive();
  startLoop();
}

function syncTargetScene() {
  if (!visible) return;
  if (wantedScene === 'feed') {
    mountScene(feedScene);
    return;
  }
  if (detailScene) {
    mountScene(detailScene);
    return;
  }
  if (detailLoading) return;
  detailLoading = import('./scenes/detail.js')
    .then(({ createDetailScene }) => {
      detailScene = createDetailScene(shared);
      if (visible && wantedScene === 'detail') {
        mountScene(detailScene);
      }
    })
    .catch((err) => console.error('[main] detail load failed:', err))
    .finally(() => {
      detailLoading = null;
    });
}

function eventToDesignPoint(event) {
  const uv = pointerToCanvasUV(event, canvas);
  if (!uv) return null;
  return {
    designPt: {
      x: (uv.x * canvas.width - ox) / scale,
      y: (uv.y * canvas.height - oy) / scale,
    },
    rawInfo: {
      pointerId: event.pointerId ?? 0,
      cssX: uv.x * viewportW,
      cssY: uv.y * viewportH,
      viewportW,
      viewportH,
    },
  };
}

for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
  canvas.addEventListener(type, (event) => {
    event.preventDefault();
    if (!visible || !activeScene) return;
    const mapped = eventToDesignPoint(event);
    if (!mapped) return;
    activeScene.onPointer(type, mapped.designPt, mapped.rawInfo);
  });
}

window.addEventListener('resize', () => {
  if (typeof dy !== 'undefined' && dy.getSafeArea) {
    safeSnapshot = dy.getSafeArea();
  }
  relayoutActive();
  drawCurrentFrame();
});

if (typeof dy !== 'undefined' && typeof dy.watchSafeArea === 'function') {
  dy.watchSafeArea((snap) => {
    safeSnapshot = snap;
    relayoutActive();
    drawCurrentFrame();
  });
}

if (typeof dy !== 'undefined' && typeof dy.onLifecycleChange === 'function') {
  dy.onLifecycleChange((lc) => {
    if (lc.type === 'hide' || lc.visible === false) {
      visible = false;
      activeScene?.cancel();
      setAudioPaused(true);
      stopLoop();
      void cloud.flushSave();
      return;
    }
    visible = true;
    setAudioPaused(false);
    wantedScene = lc.scene ?? 'feed';
    if (typeof dy.getSafeArea === 'function') {
      safeSnapshot = dy.getSafeArea();
    }
    void cloud.load();
    syncTargetScene();
  });
} else {
  syncTargetScene();
}

// 调试/自检只读句柄
window.__pastSelf = {
  getState: () => shared.state,
  getScene: () => (activeScene ? activeScene.name : null),
  getBest: () => shared.cloud.data.bestRounds,
  tapArena: (ax, ay) => activeScene && activeScene.tapArenaForTest && activeScene.tapArenaForTest(ax, ay),
};
