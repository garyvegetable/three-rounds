// 共享事件与出刀反馈消费模块（单拍即斩、因果飞行金珠、拟声词印章、擦弹近失剧场、全屏次元乱斩）

import {
  spawnParticles,
  spawnDirectionalSparks,
  spawnRing,
  spawnFloater,
  spawnWallFlash,
  spawnKanjiStamp,
  spawnChargeOrb,
  triggerHalftone,
  spawnSlashTear,
  spawnDimensionSlashes,
  spawnImpactFrame,
  spawnFlipbook,
  spawnGrazeArc,
  addDirectionalKick,
  triggerZoomPunch,
  triggerChromatic,
  triggerSquash,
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
  getFullClearFloater,
} from './copy.js';

function arenaToDesign(layout, ax, ay) {
  if (!layout) return { x: 360 + ax, y: 780 + ay };
  return {
    x: layout.arenaCx + ax * layout.arenaScale,
    y: layout.arenaCy + ay * layout.arenaScale,
  };
}

export function onDashLaunch(shared) {
  const { state, fx } = shared;
  const p = state.player;
  const isOver = p.overdriveActive;
  const ang = Math.atan2(p.dashUy, p.dashUx);

  spawnSlashTear(fx, p.dashStartX, p.dashStartY, p.dashEndX, p.dashEndY, {
    color: isOver ? '#ffd23f' : '#58eeff',
    coreColor: '#ffffff',
    width: isOver ? 30 : 16,
    dur: isOver ? 0.36 : 0.24,
    overdrive: isOver,
  });

  addDirectionalKick(fx, -p.dashUx, -p.dashUy, isOver ? 22 : 11);
  if (isOver) {
    triggerZoomPunch(fx, 0.06);
    triggerChromatic(fx, 0.72);
    triggerSpeedlines(fx, 0.95, '#ffd23f');
  }

  spawnDirectionalSparks(
    fx,
    p.dashStartX,
    p.dashStartY,
    ang + Math.PI,
    isOver ? '#ffd95a' : '#8ef8ff',
    isOver ? 18 : 10,
    isOver ? 420 : 280,
    0.6
  );
}

export function consumeGameEvents(shared, events, layout) {
  const { state, fx, cloud } = shared;
  const p = state.player;
  const cx = layout ? layout.arenaCx : 360;
  const slamY = layout ? layout.slamY : 1160;
  const dashAngle = Math.atan2(p.dashUy || 0, p.dashUx || 1);

  for (const ev of events) {
    if (ev.type === 'collect') {
      spawnParticles(fx, ev.x, ev.y, ev.bullseye ? '#fff6bd' : '#ffd95a', ev.bullseye ? 32 : 20, ev.bullseye ? 420 : 320, 6.2);
      spawnRing(fx, ev.x, ev.y, ev.bullseye ? '#ffffff' : '#ffe47a', ev.bullseye ? 136 : 96, 0.38, ev.bullseye ? 6 : 4.5);
      spawnFlipbook(fx, 'slashHit', ev.x, ev.y, {
        size: ev.bullseye ? 176 : 134,
        angle: dashAngle - 0.55,
        dur: 0.30,
        tint: ev.bullseye ? '#fff4b8' : '#ffd866',
      });
      if (ev.bullseye) {
        spawnFlipbook(fx, 'flashBurst', ev.x, ev.y, {
          size: 168,
          angle: Math.random() * Math.PI * 2,
          dur: 0.38,
          tint: '#fff6c4',
        });
      }

      // 发射因果飞行金珠砸向顶部 3 颗大金珠槽！
      if (ev.chargeGain > 0 && layout && layout.gemPositions) {
        const slotIdx = Math.max(0, Math.min(2, (ev.chargeSlot || 1) - 1));
        const startPt = arenaToDesign(layout, ev.x, ev.y);
        const targetGem = layout.gemPositions[slotIdx];
        spawnChargeOrb(fx, startPt.x, startPt.y, targetGem.x, targetGem.y);
      }

      if (ev.brokeSeal === 3) {
        // 劈碎第 3 枚生死印：大号日漫拟声词印章「破!!」
        spawnKanjiStamp(fx, '破!!', cx + 115, layout ? layout.arenaCy - 180 : 540, '#fff7b0', '#ff1f5a', 136);
        triggerHalftone(fx, 0.9, '#ffd23f');
      }

      if (ev.bullseye && !ev.wasOpeningHook) {
        spawnImpactFrame(fx, {
          dur: 0.044,
          ax: p.dashStartX,
          ay: p.dashStartY,
          bx: p.dashEndX,
          by: p.dashEndY,
          fx: ev.x,
          fy: ev.y,
          accent: '#ffb700',
        });
        spawnKanjiStamp(fx, '斬!!', cx - 120, layout ? layout.arenaCy - 160 : 560, '#fff9c4', '#ff8a00', 124);
        triggerHalftone(fx, 0.72, '#ffd23f');
        triggerZoomPunch(fx, 0.07);
        triggerChromatic(fx, 0.85);
        addDirectionalKick(fx, p.dashUx, p.dashUy, 18);
        spawnMangaSlam(fx, {
          text: getBullseyeFloater(ev.comboIndex, ev.gain),
          x: cx + (Math.random() - 0.5) * 32,
          y: slamY,
          size: 84,
          color: '#fff8c4',
          accent: '#ff8a00',
          angle: -0.09,
          dur: 0.68,
        });
        triggerSpeedlines(fx, 1.0, '#ffd95a');
      } else if (!ev.wasOpeningHook) {
        triggerZoomPunch(fx, 0.03);
        addDirectionalKick(fx, p.dashUx, p.dashUy, 9);
        spawnFloater(fx, ev.x, ev.y - 16, `+${ev.gain}`, '#ffe275', 30);
      }

      fx.shake = Math.max(fx.shake, ev.bullseye ? 13 : 6);
      fx.hitstop = Math.max(fx.hitstop, ev.bullseye ? 0.062 : 0.032);
      fx.screenFlash = ev.bullseye ? 0.82 : 0.5;
      fx.flashColor = '#ffd95a';
      playCollectStep(Math.max(1, ev.comboIndex));
      vibrate('medium');
      if (!ev.wasOpeningHook) {
        cloud.recordRun({
          rounds: state.collectedCount,
          score: state.score,
          slays: state.slayCount,
          mode: state.mode,
          dateKey: state.dateKey,
          finished: false,
        });
      }
    } else if (ev.type === 'overdrive_ready') {
      spawnFlipbook(fx, 'flashBurst', p.x, p.y, {
        size: 210,
        angle: Math.random() * Math.PI * 2,
        dur: 0.44,
        tint: '#ffe066',
      });
      triggerZoomPunch(fx, 0.07);
      triggerChromatic(fx, 0.8);
      triggerHalftone(fx, 0.78, '#ffd23f');
      spawnMangaSlam(fx, {
        text: getOverdriveReadyText(),
        x: cx,
        y: slamY,
        size: 84,
        color: '#fff9cc',
        accent: '#ff9d00',
        angle: -0.06,
        dur: 0.85,
      });
      triggerSpeedlines(fx, 1.0, '#ffd23f');
      fx.shake = Math.max(fx.shake, 11);
      fx.screenFlash = 0.78;
      fx.flashColor = '#ffd23f';
      playSfx('overdrive_ready', 0.92);
      vibrate('medium');
    } else if (ev.type === 'slay') {
      if (ev.fullClear) continue;
      spawnFlipbook(fx, 'flameBurst', ev.x, ev.y, {
        size: 212,
        angle: Math.random() * Math.PI * 2,
        dur: 0.52,
        tint: '#ff6e42',
      });
      spawnFlipbook(fx, 'slashHit', ev.x, ev.y, {
        size: 174,
        angle: dashAngle - 0.5,
        dur: 0.30,
        tint: '#ffe680',
      });
      // 沿刀锋法向双侧飙射炽金与猩红流光火花（替代硬半圆壳）
      spawnDirectionalSparks(fx, ev.x, ev.y, dashAngle + Math.PI * 0.5, '#ffd95a', 10, 420, 0.55);
      spawnDirectionalSparks(fx, ev.x, ev.y, dashAngle - Math.PI * 0.5, '#ff3a6c', 10, 420, 0.55);
      spawnParticles(fx, ev.x, ev.y, '#ffd95a', 16, 380, 5.4);
      spawnMangaSlam(fx, {
        text: getSlayFloater(ev.streak, ev.bonus),
        x: cx,
        y: slamY,
        size: 90,
        color: '#fff9d6',
        accent: '#ff1f5a',
        angle: 0.08,
        dur: 0.7,
      });
      playSfx('slay', 0.95);
      vibrate('heavy');
    } else if (ev.type === 'overdrive_full_clear') {
      // 核弹级演出：维吉尔全屏次元乱斩 + 多道黑白反色闪 + 半调网点 + 巨型「閃!!」印章
      const targets = ev.targets || [];
      spawnImpactFrame(fx, {
        dur: 0.088,
        ax: p.dashStartX,
        ay: p.dashStartY,
        bx: p.dashEndX,
        by: p.dashEndY,
        fx: ev.x,
        fy: ev.y,
        accent: '#ffd23f',
        multiSlash: true,
      });
      spawnDimensionSlashes(fx, ev.x, ev.y, targets);
      spawnKanjiStamp(fx, '閃!!', cx + 125, layout ? layout.arenaCy - 175 : 540, '#fff9cc', '#ff1f5a', 144);
      triggerHalftone(fx, 1.0, '#ffd23f');

      spawnRing(fx, ev.x, ev.y, '#ffffff', 560, 0.52, 12);
      spawnRing(fx, ev.x, ev.y, '#ffd23f', 480, 0.44, 8);
      spawnRing(fx, ev.x, ev.y, '#ff2d68', 360, 0.36, 5);
      spawnFlipbook(fx, 'flashBurst', ev.x, ev.y, {
        size: 380,
        angle: Math.random() * Math.PI * 2,
        dur: 0.52,
        tint: '#fff1a6',
      });

      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        const cutA = Math.hypot(t.x - ev.x, t.y - ev.y) > 8 ? Math.atan2(t.y - ev.y, t.x - ev.x) : dashAngle;
        // 3D 体积扇形刀光 + 3D 体积爆炎 + 沿刀路双侧高能火星（彻底告别几何硬块）
        spawnFlipbook(fx, 'slashHit', t.x, t.y, {
          size: 176 + (i % 2) * 20,
          angle: cutA - 0.55 + (i % 2 === 0 ? 0 : Math.PI),
          dur: 0.34,
          alpha: 0.94,
          tint: i % 2 === 0 ? '#ffe880' : '#ff6b8a',
        });
        spawnFlipbook(fx, 'flameBurst', t.x, t.y, {
          size: 238 + (i % 3) * 24,
          angle: Math.random() * Math.PI * 2,
          dur: 0.65,
          tint: i % 2 === 0 ? '#ff6438' : '#ffb84d',
        });
        spawnDirectionalSparks(fx, t.x, t.y, cutA + Math.PI * 0.5, '#ffd95a', 8, 460, 0.5);
        spawnDirectionalSparks(fx, t.x, t.y, cutA - Math.PI * 0.5, '#ff3a6c', 8, 460, 0.5);
        spawnParticles(fx, t.x, t.y, '#ffd95a', 10, 400, 5.5);
        spawnRing(fx, t.x, t.y, '#fff5b0', 110, 0.36, 5);
      }

      spawnMangaSlam(fx, {
        text: getFullClearFloater(targets.length, ev.wasOpeningHook),
        x: cx,
        y: slamY,
        size: 94,
        color: '#fff9d6',
        accent: '#ff1f5a',
        angle: -0.075,
        dur: 0.92,
      });

      triggerZoomPunch(fx, 0.13);
      triggerChromatic(fx, 1.0);
      addDirectionalKick(fx, p.dashUx || 1, p.dashUy || 0, 30);
      triggerSpeedlines(fx, 1.5, '#ffd95a');
      fx.shake = 24;
      fx.hitstop = Math.max(fx.hitstop, 0.125);
      fx.screenFlash = 1.0;
      fx.flashColor = '#ffe47a';
      playSfx('slay', 1.0);
      playSfx('overdrive_ready', 0.72);
      vibrate('heavy');
      cloud.recordRun({
        rounds: state.collectedCount,
        score: state.score,
        slays: state.slayCount,
        mode: state.mode,
        dateKey: state.dateKey,
        finished: false,
      });
    } else if (ev.type === 'opening_power_stripped') {
      // 首刀爽完后的戏剧反转：3 颗金珠熄灭 + 第 1 只索命红鬼凝形预警
      spawnRing(fx, ev.x, ev.y, '#ff235d', 95, 0.5, 5);
      playSfx('spawn', 0.65);
    } else if (ev.type === 'overdrive_shockwave') {
      spawnRing(fx, ev.x, ev.y, '#fff5b0', ev.radius, 0.45, 9);
      spawnParticles(fx, ev.x, ev.y, '#ffd95a', 20, 360, 5.8);
      triggerZoomPunch(fx, 0.06);
      fx.shake = Math.max(fx.shake, 10);
    } else if (ev.type === 'wall') {
      const ang = Math.atan2(ev.y, ev.x);
      spawnWallFlash(fx, ang);
      triggerSquash(fx, ang, 1.0);
      addDirectionalKick(fx, Math.cos(ang), Math.sin(ang), 14);
      spawnDirectionalSparks(fx, ev.x, ev.y, ang + Math.PI, '#8ef8ff', 11, 240, 1.05);
      playSfx('wall', 0.58);
    } else if (ev.type === 'ghost_spawn') {
      spawnRing(fx, ev.x, ev.y, '#ff4678', 68, 0.42, 3.8);
      spawnFlipbook(fx, 'flashBurst', ev.x, ev.y, {
        size: 118,
        angle: Math.random() * Math.PI * 2,
        dur: 0.36,
        alpha: 0.85,
        tint: '#ff4274',
      });
      if (state.collectedCount === 3 || state.collectedCount === 6 || state.collectedCount === 10) {
        triggerSpeedlines(fx, 0.85, '#ff3a6c');
        triggerChromatic(fx, 0.55);
      }
      playSfx('spawn', 0.52);
    } else if (ev.type === 'graze') {
      // 擦弹近失剧场：0.18s 慢动作心跳特写 + 血红「危!!」大印章 + 高压锯齿电弧 + 飞行金珠！
      if (ev.px != null && ev.gx != null) {
        spawnGrazeArc(fx, ev.px, ev.py, ev.gx, ev.gy);
      }
      if (ev.chargeGain > 0 && layout && layout.gemPositions) {
        const slotIdx = Math.max(0, Math.min(2, (ev.chargeSlot || 1) - 1));
        const startPt = arenaToDesign(layout, ev.x, ev.y);
        const targetGem = layout.gemPositions[slotIdx];
        spawnChargeOrb(fx, startPt.x, startPt.y, targetGem.x, targetGem.y);
      }
      spawnKanjiStamp(fx, '危!!', cx - 125, layout ? layout.arenaCy - 170 : 550, '#ffffff', '#ff1755', 136);
      triggerHalftone(fx, 0.85, '#ff1755');
      fx.nearMissSlowmo = 0.18;

      spawnParticles(fx, ev.x, ev.y, '#6cf3ff', 18, 340, 5.2);
      spawnRing(fx, ev.x, ev.y, '#6cf3ff', 80, 0.28, 4.5);
      triggerChromatic(fx, 0.65);
      triggerZoomPunch(fx, 0.055);
      const label = getGrazeFloater(ev.streak, state.grazeCount);
      spawnMangaSlam(fx, {
        text: label,
        x: cx + (Math.random() - 0.5) * 44,
        y: slamY,
        size: ev.streak >= 2 ? 92 : 82,
        color: '#ffffff',
        accent: ev.streak >= 2 ? '#ff1f5a' : '#00b4ff',
        angle: 0.085,
        dur: 0.64,
      });
      triggerSpeedlines(fx, 0.95, '#6cf3ff');
      fx.shake = Math.max(fx.shake, 10);
      fx.hitstop = Math.max(fx.hitstop, 0.055);
      playGrazeStep(ev.streak);
      vibrate('light');
    } else if (ev.type === 'death') {
      spawnImpactFrame(fx, {
        dur: 0.075,
        ax: p.dashStartX,
        ay: p.dashStartY,
        bx: ev.x,
        by: ev.y,
        fx: ev.x,
        fy: ev.y,
        accent: '#ff1755',
      });
      spawnKanjiStamp(fx, '絕!!', cx + 115, layout ? layout.arenaCy - 165 : 555, '#ffffff', '#ff1755', 140);
      triggerHalftone(fx, 1.0, '#ff1755');
      spawnParticles(fx, ev.x, ev.y, '#ff2662', 44, 520, 7.2);
      spawnParticles(fx, ev.x, ev.y, '#ffffff', 22, 380, 5.5);
      spawnRing(fx, ev.x, ev.y, '#ff3a6c', 195, 0.6, 7.5);
      spawnFlipbook(fx, 'flameBurst', ev.x, ev.y, {
        size: 260,
        angle: Math.random() * Math.PI * 2,
        dur: 0.62,
        tint: '#ff3660',
      });
      triggerSpeedlines(fx, 1.3, '#ff235d');
      triggerChromatic(fx, 1.0);
      triggerZoomPunch(fx, 0.11);
      addDirectionalKick(fx, p.dashUx || 1, p.dashUy || 0, 28);
      fx.shake = 22;
      fx.hitstop = 0.115;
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
