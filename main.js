// 《三回合》抖音小站主入口（唯一生命周期 + WebGL2 SDF 优先渲染管线 + 安全区 + deferFeedReady + 云档）

import { pointerToCanvasUV } from './pointer-coordinates.js';
import { createCloudStore } from './cloud-progress.js';
import { createGameState } from './core/engine.js';
import { DESIGN_W, DESIGN_H, createFxState, computeSafeDesignBox } from './core/renderer.js';
import { createGlRenderer } from './core/gl-renderer.js';
import { setAudioPaused, getAudioStats } from './core/audio.js';
import { createFeedScene } from './scenes/feed.js';

const ready = typeof dy !== 'undefined' && dy.deferFeedReady ? dy.deferFeedReady() : () => {};
const canvas = document.getElementById('game');

// 严格先取 WebGL2（绝不先调 getContext('2d') 锁死主画布），极端老旧环境自动降级 Canvas 2D
const glRenderer = createGlRenderer(canvas);
const fallbackCtx = glRenderer ? null : canvas.getContext('2d', { alpha: false });

const MAX_CANVAS_PIXELS = 2_400_000; // 移动端 390x844@2x (1.32MP) 满画质，桌面 4K 防爆到 8.3MP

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

const frameMetrics = { width: 780, height: 1688, scale: 1, ox: 0, oy: 0 };

void cloud.load();

function applyCanvasMetrics() {
  viewportW = Math.max(1, window.innerWidth || 390);
  viewportH = Math.max(1, window.innerHeight || 844);
  dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));

  let pixelW = Math.round(viewportW * dpr);
  let pixelH = Math.round(viewportH * dpr);
  const totalPixels = pixelW * pixelH;
  if (totalPixels > MAX_CANVAS_PIXELS) {
    const shrink = Math.sqrt(MAX_CANVAS_PIXELS / totalPixels);
    pixelW = Math.max(1, Math.round(pixelW * shrink));
    pixelH = Math.max(1, Math.round(pixelH * shrink));
    dpr = pixelW / viewportW;
  }

  if (canvas.width !== pixelW) canvas.width = pixelW;
  if (canvas.height !== pixelH) canvas.height = pixelH;

  scale = Math.min(canvas.width / DESIGN_W, canvas.height / DESIGN_H);
  ox = (canvas.width - DESIGN_W * scale) * 0.5;
  oy = (canvas.height - DESIGN_H * scale) * 0.5;

  frameMetrics.width = canvas.width;
  frameMetrics.height = canvas.height;
  frameMetrics.scale = scale;
  frameMetrics.ox = ox;
  frameMetrics.oy = oy;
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
  if (glRenderer) {
    activeScene.render(glRenderer, frameMetrics);
  } else if (fallbackCtx) {
    fallbackCtx.setTransform(1, 0, 0, 1, 0, 0);
    fallbackCtx.fillStyle = '#05060c';
    fallbackCtx.fillRect(0, 0, canvas.width, canvas.height);
    fallbackCtx.setTransform(scale, 0, 0, scale, ox, oy);
    activeScene.render(fallbackCtx, frameMetrics);
  }

  if (!readyFired && activeScene.playable()) {
    readyFired = true;
    ready();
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

// 桌面键盘支持（itch.io / B站 PC 端）：Space/Enter 短按即斩、长按凝神松手出刀；R 阵亡重开
let keyDownActive = false;
function keyboardDesignPoint() {
  return {
    designPt: { x: DESIGN_W * 0.5, y: DESIGN_H * 0.55 },
    rawInfo: {
      pointerId: 999,
      cssX: viewportW * 0.5,
      cssY: viewportH * 0.55,
      viewportW,
      viewportH,
    },
  };
}

window.addEventListener('keydown', (event) => {
  if (!visible || !activeScene || event.repeat) return;
  const code = event.code;
  if (code === 'Space' || code === 'Enter' || code === 'KeyZ' || code === 'KeyJ') {
    event.preventDefault();
    if (keyDownActive) return;
    keyDownActive = true;
    const pt = keyboardDesignPoint();
    activeScene.onPointer('pointerdown', pt.designPt, pt.rawInfo);
  } else if (code === 'KeyR' && shared.state.phase === 'gameover') {
    event.preventDefault();
    const pt = keyboardDesignPoint();
    activeScene.onPointer('pointerdown', pt.designPt, pt.rawInfo);
    activeScene.onPointer('pointerup', pt.designPt, pt.rawInfo);
  }
});

window.addEventListener('keyup', (event) => {
  if (!keyDownActive) return;
  const code = event.code;
  if (code === 'Space' || code === 'Enter' || code === 'KeyZ' || code === 'KeyJ') {
    event.preventDefault();
    keyDownActive = false;
    if (!visible || !activeScene) return;
    const pt = keyboardDesignPoint();
    activeScene.onPointer('pointerup', pt.designPt, pt.rawInfo);
  }
});

window.addEventListener('blur', () => {
  if (keyDownActive && activeScene) {
    keyDownActive = false;
    const pt = keyboardDesignPoint();
    activeScene.onPointer('pointercancel', pt.designPt, pt.rawInfo);
  }
});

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

// 只读自检与性能遥测句柄
window.__pastSelf = {
  getState: () => shared.state,
  getScene: () => (activeScene ? activeScene.name : null),
  getBest: () => shared.cloud.data.bestRounds,
  getRendererStats: () => (glRenderer ? glRenderer.getStats() : { backend: 'canvas2d-fallback' }),
  getAudioStats,
  tapArena: (ax, ay) => activeScene && activeScene.tapArenaForTest && activeScene.tapArenaForTest(ax, ay),
};
