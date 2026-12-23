// Feed 独立场景：严格独立单击（pointerup 位移 <= 24px），绝无拖动/长按/业务弹窗

import { createGameState, triggerTap, stepGame } from '../core/engine.js';
import {
  buildArenaLayout,
  createFxState,
  spawnRing,
  spawnTapRipple,
  updateFx,
  renderGame,
} from '../core/renderer.js';
import { consumeGameEvents, onDashLaunch } from '../core/session-fx.js';
import { unlockAudio, playSfx, vibrate } from '../core/audio.js';

export function createFeedScene(shared) {
  let layout = null;
  let down = null;

  function restart() {
    shared.state = createGameState({ mode: 'endless' });
    shared.fx = createFxState();
  }

  function handleTap(designPt) {
    unlockAudio();
    const { state, fx } = shared;

    if (state.phase === 'gameover') {
      if (fx.deathAge >= 0.4) {
        restart();
        playSfx('wall', 0.65);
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
    name: 'feed',
    onLayout(safeBox) {
      down = null;
      layout = buildArenaLayout(safeBox, false);
    },
    cancel() {
      down = null;
    },
    playable() {
      return Boolean(layout);
    },
    onPointer(type, designPt, rawInfo) {
      if (!layout) return;
      const pid = rawInfo ? rawInfo.pointerId : 0;
      if (type === 'pointerdown') {
        down = { id: pid, x: designPt.x, y: designPt.y };
      } else if (type === 'pointerup') {
        if (!down || down.id !== pid) return;
        const dist = Math.hypot(designPt.x - down.x, designPt.y - down.y);
        down = null;
        if (dist <= 24) {
          handleTap(designPt);
        }
      } else if (type === 'pointercancel') {
        down = null;
      }
    },
    update(dt) {
      const { state, fx } = shared;
      if (fx.hitstop > 0) {
        fx.hitstop = Math.max(0, fx.hitstop - dt);
        updateFx(fx, dt * 0.25, state.phase === 'gameover', state, dt);
        return;
      }
      if (state.phase === 'playing') {
        const events = stepGame(state, dt);
        consumeGameEvents(shared, events, layout);
      }
      updateFx(fx, dt, state.phase === 'gameover', state);
    },
    render(ctx) {
      if (!layout) return;
      renderGame(ctx, shared.state, shared.fx, layout, {
        bestRounds: shared.cloud.data.bestRounds,
        archive: shared.cloud.data,
        bulletTime: false,
      });
    },
    tapArenaForTest(ax, ay) {
      if (!layout) return;
      handleTap({ x: layout.arenaCx + ax * layout.arenaScale, y: layout.arenaCy + ay * layout.arenaScale });
    },
  };
}
