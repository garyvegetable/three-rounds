// 详情页独立场景：单拍即斩 + 按住进满格凝神子弹时间微调、松手斩出 + 顶部切「无尽 / 今日同序」

import { createGameState, triggerTap, stepGame } from '../core/engine.js';
import {
  buildArenaLayout,
  hitTestRect,
  createFxState,
  spawnTapRipple,
  updateFx,
  renderGame,
} from '../core/renderer.js';
import { consumeGameEvents, onDashLaunch } from '../core/session-fx.js';
import { unlockAudio, playSfx, vibrate } from '../core/audio.js';

const BULLET_TIME_HOLD_MS = 110;
const BULLET_TIME_MAX_SEC = 2.4;

export function createDetailScene(shared) {
  let layout = null;
  let down = null;
  let bulletTimeActive = false;
  let bulletTimeUsed = 0;

  function isEdgeProtected(rawInfo) {
    if (!rawInfo || !rawInfo.viewportW || !rawInfo.viewportH) return false;
    const { cssX, cssY, viewportW, viewportH } = rawInfo;
    if (!Number.isFinite(cssX) || !Number.isFinite(cssY)) return false;
    if (cssX < 24) return true;
    if (cssX > viewportW - 44) return true;
    if (cssY > viewportH - 28) return true;
    return false;
  }

  function startMode(mode, withHook = false) {
    shared.state = createGameState({ mode, openingHook: withHook });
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
    if (shared.state) shared.state.manualFocus = false;
  }

  function handleActionTap(designPt) {
    unlockAudio();
    const { state, fx } = shared;

    if (layout && hitTestRect(designPt, layout.endlessBtn)) {
      if (state.mode !== 'endless' || state.phase === 'gameover') startMode('endless', false);
      return;
    }
    if (layout && hitTestRect(designPt, layout.dailyBtn)) {
      if (state.mode !== 'daily' || state.phase === 'gameover') startMode('daily', false);
      return;
    }

    if (state.phase === 'gameover') {
      if (fx.deathAge >= 0.35) {
        startMode(state.mode, false);
      }
      return;
    }

    const action = triggerTap(state);
    if (action === 'dash') {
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
          canFocus:
            !inModeBar &&
            shared.state.phase === 'playing' &&
            shared.state.player.mode === 'orbit' &&
            !shared.state.isOpeningHook,
        };
        bulletTimeActive = false;
        bulletTimeUsed = 0;
      } else if (type === 'pointerup') {
        if (!down || down.id !== pid) return;
        const wasBullet = bulletTimeActive;
        const dist = Math.hypot(designPt.x - down.x, designPt.y - down.y);
        clearHold();
        if (wasBullet || dist <= 40) {
          handleActionTap(designPt);
        }
      } else if (type === 'pointercancel') {
        clearHold();
      }
    },
    update(dt) {
      const { state, fx } = shared;

      if (down && down.canFocus && state.phase === 'playing' && state.player.mode === 'orbit') {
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
      state.manualFocus = bulletTimeActive;

      if (fx.hitstop > 0) {
        fx.hitstop = Math.max(0, fx.hitstop - dt);
        updateFx(fx, dt * 0.25, state.phase === 'gameover', state, dt);
        return;
      }

      const simDt = fx.nearMissSlowmo > 0 ? dt * 0.32 : dt;
      if (state.phase === 'playing') {
        const events = stepGame(state, simDt);
        consumeGameEvents(shared, events, layout);
      }
      updateFx(fx, simDt, state.phase === 'gameover', state, dt);
    },
    render(target, metrics) {
      if (!layout) return;
      const opts = {
        bestRounds: shared.cloud.data.bestRounds,
        archive: shared.cloud.data,
        bulletTime: bulletTimeActive,
      };
      if (target && target.type === 'webgl2-sdf') {
        target.render(shared.state, shared.fx, layout, metrics, opts);
      } else {
        renderGame(target, shared.state, shared.fx, layout, opts);
      }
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
