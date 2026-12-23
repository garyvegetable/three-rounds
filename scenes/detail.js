// 详情页独立场景：无缝接续 Feed 进度 + 顶部切「无尽 / 今日同序」 + 按住进 0.35x 子弹时间微调出刀

import { createGameState, triggerTap, stepGame } from '../core/engine.js';
import {
  buildArenaLayout,
  hitTestRect,
  createFxState,
  spawnRing,
  spawnTapRipple,
  updateFx,
  renderGame,
} from '../core/renderer.js';
import { consumeGameEvents, onDashLaunch } from '../core/session-fx.js';
import { unlockAudio, playSfx, vibrate } from '../core/audio.js';

const BULLET_TIME_HOLD_MS = 120;
const BULLET_TIME_MAX_SEC = 1.8;

export function createDetailScene(shared) {
  let layout = null;
  let down = null; // { id, x, y, time, startedInAim }
  let bulletTimeActive = false;
  let bulletTimeUsed = 0;

  function isEdgeProtected(rawInfo) {
    if (!rawInfo || !rawInfo.viewportW || !rawInfo.viewportH) return false;
    const { cssX, cssY, viewportW, viewportH } = rawInfo;
    if (!Number.isFinite(cssX) || !Number.isFinite(cssY)) return false;
    if (cssX < 24) return true; // 左侧系统右滑返回
    if (cssX > viewportW - 44) return true; // 右侧 44pt 个人主页热区
    if (cssY > viewportH - 28) return true; // 底部系统手势条
    return false;
  }

  function startMode(mode) {
    shared.state = createGameState({ mode });
    shared.fx = createFxState();
    bulletTimeActive = false;
    bulletTimeUsed = 0;
    playSfx('lock', 0.7);
    vibrate('light');
  }

  function clearHold() {
    down = null;
    bulletTimeActive = false;
    bulletTimeUsed = 0;
  }

  function handleActionTap(designPt) {
    unlockAudio();
    const { state, fx } = shared;

    // 顶部「无尽 / 今日同序」模式切换胶囊
    if (layout && hitTestRect(designPt, layout.endlessBtn)) {
      if (state.mode !== 'endless' || state.phase === 'gameover') startMode('endless');
      return;
    }
    if (layout && hitTestRect(designPt, layout.dailyBtn)) {
      if (state.mode !== 'daily' || state.phase === 'gameover') startMode('daily');
      return;
    }

    if (state.phase === 'gameover') {
      if (fx.deathAge >= 0.4) {
        startMode(state.mode);
      }
      return;
    }

    const action = triggerTap(state);
    if (action === 'aim') {
      spawnRing(fx, state.player.x, state.player.y, '#74f0ff', 54, 0.24, 3);
      playSfx('lock', 0.75);
      vibrate('light');
    } else if (action === 'dash') {
      if (layout) {
        const ax = (designPt.x - layout.arenaCx) / layout.arenaScale;
        const ay = (designPt.y - layout.arenaCy) / layout.arenaScale;
        spawnTapRipple(fx, ax, ay);
      }
      onDashLaunch(shared);
      playSfx('dash', 0.85);
      vibrate('medium');
    }
  }

  return {
    name: 'detail',
    onLayout(safeBox) {
      clearHold();
      layout = buildArenaLayout(safeBox, true);
    },
    cancel() {
      clearHold();
    },
    playable() {
      return Boolean(layout);
    },
    onPointer(type, designPt, rawInfo) {
      if (!layout) return;
      const pid = rawInfo ? rawInfo.pointerId : 0;
      if (type === 'pointerdown') {
        if (isEdgeProtected(rawInfo)) return;
        unlockAudio();
        const inModeBar =
          hitTestRect(designPt, layout.endlessBtn) || hitTestRect(designPt, layout.dailyBtn);
        down = {
          id: pid,
          x: designPt.x,
          y: designPt.y,
          time: performance.now(),
          startedInAim: !inModeBar && shared.state.phase === 'playing' && shared.state.player.mode === 'aim',
        };
        bulletTimeActive = false;
        bulletTimeUsed = 0;
      } else if (type === 'pointerup') {
        if (!down || down.id !== pid) return;
        const wasBullet = bulletTimeActive;
        const dist = Math.hypot(designPt.x - down.x, designPt.y - down.y);
        clearHold();
        // 按住进入子弹时间后松手直接斩出；否则常规点击触发
        if (wasBullet || dist <= 40) {
          handleActionTap(designPt);
        }
      } else if (type === 'pointercancel') {
        clearHold();
      }
    },
    update(dt) {
      const { state, fx } = shared;

      // 详情页专属：aim 状态按住超过 120ms 自动切入 0.35x 子弹时间，最多 1.8 秒
      if (
        down &&
        down.startedInAim &&
        state.phase === 'playing' &&
        state.player.mode === 'aim'
      ) {
        if (!bulletTimeActive && performance.now() - down.time >= BULLET_TIME_HOLD_MS) {
          bulletTimeActive = true;
        }
        if (bulletTimeActive) {
          bulletTimeUsed += dt;
          if (bulletTimeUsed >= BULLET_TIME_MAX_SEC) {
            bulletTimeActive = false;
          }
        }
      } else {
        bulletTimeActive = false;
      }

      if (fx.hitstop > 0) {
        fx.hitstop = Math.max(0, fx.hitstop - dt);
        updateFx(fx, dt * 0.25, state.phase === 'gameover', state, dt);
        return;
      }

      const simDt = bulletTimeActive ? dt * 0.35 : dt;
      if (state.phase === 'playing') {
        const events = stepGame(state, simDt);
        consumeGameEvents(shared, events, layout);
      }
      updateFx(fx, simDt, state.phase === 'gameover', state);
    },
    render(ctx) {
      if (!layout) return;
      renderGame(ctx, shared.state, shared.fx, layout, {
        bestRounds: shared.cloud.data.bestRounds,
        archive: shared.cloud.data,
        bulletTime: bulletTimeActive,
      });
    },
    tapArenaForTest(ax, ay) {
      if (!layout) return;
      handleActionTap({
        x: layout.arenaCx + ax * layout.arenaScale,
        y: layout.arenaCy + ay * layout.arenaScale,
      });
    },
  };
}
