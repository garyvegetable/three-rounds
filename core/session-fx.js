// 共享事件消费模块（Feed 与详情页共用一套粒子、漫画大字、音效、震动和云档落盘）

import {
  spawnParticles,
  spawnRing,
  spawnFloater,
  spawnWallFlash,
  spawnMangaSlam,
  triggerSpeedlines,
} from './renderer.js';
import {
  playSfx,
  playCollectStep,
  playGrazeStep,
  vibrate,
} from './audio.js';
import {
  getBullseyeFloater,
  getGrazeFloater,
  getOverdriveReadyText,
  getSlayFloater,
} from './copy.js';

export function consumeGameEvents(shared, events, layout) {
  const { state, fx, cloud } = shared;
  const cx = layout ? layout.arenaCx : 360;
  const slamY = layout ? layout.slamY : 1160;

  for (const ev of events) {
    if (ev.type === 'collect') {
      spawnParticles(fx, ev.x, ev.y, ev.bullseye ? '#fff5b0' : '#ffd95a', ev.bullseye ? 28 : 20, 330, 5.5);
      spawnRing(fx, ev.x, ev.y, ev.bullseye ? '#ffffff' : '#ffe47a', ev.bullseye ? 115 : 92, 0.38, 4.5);
      if (ev.bullseye) {
        spawnMangaSlam(fx, {
          text: getBullseyeFloater(ev.comboIndex, ev.gain),
          x: cx + (Math.random() - 0.5) * 32,
          y: slamY,
          size: 82,
          color: '#fff8c4',
          accent: '#ff8a00',
          angle: -0.09,
          dur: 0.68,
        });
        triggerSpeedlines(fx, 0.95, '#ffd95a');
      } else {
        spawnFloater(fx, ev.x, ev.y - 16, `+${ev.gain}`, '#ffe275', 30);
      }
      fx.shake = Math.max(fx.shake, ev.bullseye ? 12 : 7);
      fx.hitstop = Math.max(fx.hitstop, ev.bullseye ? 0.055 : 0.032);
      fx.screenFlash = ev.bullseye ? 0.78 : 0.55;
      fx.flashColor = '#ffd95a';
      playCollectStep(ev.comboIndex);
      vibrate('medium');
      cloud.recordRun({
        rounds: state.collectedCount,
        score: state.score,
        slays: state.slayCount,
        mode: state.mode,
        dateKey: state.dateKey,
        finished: false,
      });
    } else if (ev.type === 'overdrive_ready') {
      spawnMangaSlam(fx, {
        text: getOverdriveReadyText(),
        x: cx,
        y: slamY,
        size: 86,
        color: '#fff9cc',
        accent: '#ff9d00',
        angle: -0.06,
        dur: 0.85,
      });
      triggerSpeedlines(fx, 1.0, '#ffd23f');
      fx.shake = Math.max(fx.shake, 11);
      fx.screenFlash = 0.72;
      fx.flashColor = '#ffd23f';
      playSfx('overdrive_ready', 0.92);
      vibrate('medium');
    } else if (ev.type === 'slay') {
      spawnParticles(fx, ev.x, ev.y, '#ffd95a', 32, 410, 6);
      spawnParticles(fx, ev.x, ev.y, '#ff336a', 18, 320, 5);
      spawnRing(fx, ev.x, ev.y, '#fff5b0', 140, 0.42, 6);
      spawnMangaSlam(fx, {
        text: getSlayFloater(ev.streak, ev.bonus),
        x: cx + (Math.random() - 0.5) * 44,
        y: slamY,
        size: ev.streak >= 2 ? 98 : 92,
        color: '#fff9d6',
        accent: '#ff1f5a',
        angle: 0.08,
        dur: 0.72,
      });
      triggerSpeedlines(fx, 1.0, '#ffd95a');
      fx.shake = Math.max(fx.shake, 16);
      fx.hitstop = Math.max(fx.hitstop, 0.075);
      fx.screenFlash = 0.88;
      fx.flashColor = '#ffd95a';
      playSfx('slay', 0.95);
      vibrate('heavy');
      cloud.recordRun({
        rounds: state.collectedCount,
        score: state.score,
        slays: state.slayCount,
        mode: state.mode,
        dateKey: state.dateKey,
        finished: false,
      });
    } else if (ev.type === 'wall') {
      const ang = Math.atan2(ev.y, ev.x);
      spawnWallFlash(fx, ang);
      spawnParticles(fx, ev.x, ev.y, '#9cf4ff', 8, 170, 3.2);
      playSfx('wall', 0.55);
    } else if (ev.type === 'ghost_spawn') {
      spawnRing(fx, ev.x, ev.y, '#ff4678', 58, 0.42, 3);
      if (state.collectedCount === 3 || state.collectedCount === 10 || state.collectedCount === 20) {
        triggerSpeedlines(fx, 0.78, '#ff3a6c');
      }
      playSfx('spawn', 0.52);
    } else if (ev.type === 'graze') {
      spawnParticles(fx, ev.x, ev.y, '#6cf3ff', 16, 300, 4.5);
      spawnRing(fx, ev.x, ev.y, '#6cf3ff', 68, 0.26, 3.8);
      const label = getGrazeFloater(ev.streak, state.grazeCount);
      spawnMangaSlam(fx, {
        text: label,
        x: cx + (Math.random() - 0.5) * 44,
        y: slamY,
        size: ev.streak >= 2 ? 92 : 80,
        color: '#ffffff',
        accent: ev.streak >= 2 ? '#ff1f5a' : '#00b4ff',
        angle: 0.085,
        dur: 0.64,
      });
      triggerSpeedlines(fx, 0.85, '#6cf3ff');
      fx.shake = Math.max(fx.shake, 9);
      fx.hitstop = Math.max(fx.hitstop, 0.055);
      playGrazeStep(ev.streak);
      vibrate('light');
    } else if (ev.type === 'death') {
      spawnParticles(fx, ev.x, ev.y, '#ff336a', 38, 440, 6.5);
      spawnParticles(fx, ev.x, ev.y, '#ffffff', 18, 310, 4.5);
      spawnRing(fx, ev.x, ev.y, '#ff3a6c', 175, 0.58, 6.5);
      triggerSpeedlines(fx, 1.0, '#ff235d');
      fx.shake = 22;
      fx.hitstop = 0.1;
      fx.screenFlash = 1.0;
      fx.flashColor = '#ff2a68';
      fx.deathAge = 0;
      playSfx('death', 0.92);
      vibrate('heavy');
      cloud.recordRun({
        rounds: state.collectedCount,
        score: state.score,
        slays: state.slayCount,
        mode: state.mode,
        dateKey: state.dateKey,
        finished: true,
      });
    }
  }
}
