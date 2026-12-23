// 共享事件与出刀反馈消费模块（居合刀光、黑白一闪冲击帧、断影飞散、擦弹电弧、方向震屏、云档）

import {
  spawnParticles,
  spawnDirectionalSparks,
  spawnRing,
  spawnFloater,
  spawnWallFlash,
  spawnSlashTear,
  spawnDimensionSlashes,
  spawnImpactFrame,
  spawnSlicedGhost,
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
  getShockwaveFloater,
} from './copy.js';

// Beat 2 出刀瞬间调用：居合撕裂刀光 + 方向反冲震屏 + 起刀尖锐火花
export function onDashLaunch(shared) {
  const { state, fx } = shared;
  const p = state.player;
  const isOver = p.overdriveActive;
  const ang = Math.atan2(p.dashUy, p.dashUx);

  spawnSlashTear(fx, p.dashStartX, p.dashStartY, p.dashEndX, p.dashEndY, {
    color: isOver ? '#ffd23f' : '#58eeff',
    coreColor: '#ffffff',
    width: isOver ? 28 : 15,
    dur: isOver ? 0.36 : 0.24,
    overdrive: isOver,
  });

  // 反冲镜头推力（沿出刀反方向猛推一下）
  addDirectionalKick(fx, -p.dashUx, -p.dashUy, isOver ? 22 : 11);
  if (isOver) {
    triggerZoomPunch(fx, 0.06);
    triggerChromatic(fx, 0.7);
    triggerSpeedlines(fx, 0.9, '#ffd23f');
  }

  // 起刀点反向喷射尖锐刀花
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
      spawnRing(fx, ev.x, ev.y, ev.bullseye ? '#ffffff' : '#ffe47a', ev.bullseye ? 132 : 96, 0.38, ev.bullseye ? 6 : 4.5);

      if (ev.bullseye) {
        // 穿心暴击：2 帧黑白漫画一闪 + 强色散 + Zoom Punch + 巨字砸屏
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
      } else {
        triggerZoomPunch(fx, 0.03);
        addDirectionalKick(fx, p.dashUx, p.dashUy, 9);
        const chargeTag = ev.chargeGain > 0 ? ` 剑气+${ev.chargeGain}` : '';
        spawnFloater(fx, ev.x, ev.y - 16, `+${ev.gain}${chargeTag}`, '#ffe275', 28);
      }

      fx.shake = Math.max(fx.shake, ev.bullseye ? 13 : 6);
      fx.hitstop = Math.max(fx.hitstop, ev.bullseye ? 0.062 : 0.032);
      fx.screenFlash = ev.bullseye ? 0.82 : 0.5;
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
      triggerZoomPunch(fx, 0.065);
      triggerChromatic(fx, 0.78);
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
      fx.screenFlash = 0.75;
      fx.flashColor = '#ffd23f';
      playSfx('overdrive_ready', 0.92);
      vibrate('medium');
    } else if (ev.type === 'slay') {
      // 若本次斩影已链式触发全屏清场，则交由紧随其后的 overdrive_full_clear 统一拉满核弹级演出
      if (ev.fullClear) continue;
      spawnImpactFrame(fx, {
        dur: 0.068,
        ax: p.dashStartX,
        ay: p.dashStartY,
        bx: p.dashEndX,
        by: p.dashEndY,
        fx: ev.x,
        fy: ev.y,
        accent: '#ff1f5a',
      });
      spawnSlicedGhost(fx, ev.x, ev.y, dashAngle, '#ff235d');
      spawnParticles(fx, ev.x, ev.y, '#ffd95a', 34, 460, 6.8);
      spawnParticles(fx, ev.x, ev.y, '#ff2d66', 22, 380, 6.0);
      spawnRing(fx, ev.x, ev.y, '#fff5b0', 165, 0.44, 7);
      triggerZoomPunch(fx, 0.1);
      triggerChromatic(fx, 1.0);
      addDirectionalKick(fx, p.dashUx, p.dashUy, 26);

      spawnMangaSlam(fx, {
        text: getSlayFloater(ev.streak, ev.bonus),
        x: cx + (Math.random() - 0.5) * 44,
        y: slamY,
        size: ev.streak >= 2 ? 98 : 92,
        color: '#fff9d6',
        accent: '#ff1f5a',
        angle: 0.08,
        dur: 0.74,
      });
      triggerSpeedlines(fx, 1.2, '#ffd95a');
      fx.shake = Math.max(fx.shake, 16);
      fx.hitstop = Math.max(fx.hitstop, 0.09);
      fx.screenFlash = 0.92;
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
    } else if (ev.type === 'overdrive_full_clear') {
      // 核弹级演出：斩中一颗即清空全屏红影（多道黑白反色次元斩 + 贯穿全屏交叉金红剑网 + 560px 全屏冲击金波 + 万影断尸）
      const targets = ev.targets || [];
      spawnImpactFrame(fx, {
        dur: 0.085,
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

      // 冲破圆盘边界的三重全屏炽金冲击波！
      spawnRing(fx, ev.x, ev.y, '#ffffff', 560, 0.52, 12);
      spawnRing(fx, ev.x, ev.y, '#ffd23f', 480, 0.44, 8);
      spawnRing(fx, ev.x, ev.y, '#ff2d68', 360, 0.36, 5);

      // 全场每一只红影同时被拦腰斩断飞散 + 喷涌金红尖锐刀花
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        const cutA = Math.hypot(t.x - ev.x, t.y - ev.y) > 8 ? Math.atan2(t.y - ev.y, t.x - ev.x) : dashAngle;
        spawnSlicedGhost(fx, t.x, t.y, cutA, '#ff235d');
        spawnParticles(fx, t.x, t.y, '#ffd95a', 18, 440, 6.8);
        spawnParticles(fx, t.x, t.y, '#ff2d66', 14, 360, 6.0);
        spawnRing(fx, t.x, t.y, '#fff5b0', 110, 0.36, 5);
      }

      spawnMangaSlam(fx, {
        text: getFullClearFloater(targets.length),
        x: cx,
        y: slamY,
        size: 96,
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
    } else if (ev.type === 'overdrive_shockwave') {
      // 暴走落地引爆大半屏 220px 炽金清场冲击波！
      spawnRing(fx, ev.x, ev.y, '#fff5b0', ev.radius, 0.45, 9);
      spawnRing(fx, ev.x, ev.y, '#ffaa00', ev.radius * 0.85, 0.36, 5);
      spawnParticles(fx, ev.x, ev.y, '#ffd95a', 26, 420, 6.2);
      triggerZoomPunch(fx, 0.085);
      triggerChromatic(fx, 0.85);
      fx.shake = Math.max(fx.shake, 14);
      fx.screenFlash = Math.max(fx.screenFlash, 0.78);
      fx.flashColor = '#ffd23f';

      if (ev.blasted && ev.blasted.length > 0) {
        spawnImpactFrame(fx, {
          dur: 0.06,
          ax: p.dashStartX,
          ay: p.dashStartY,
          bx: ev.x,
          by: ev.y,
          fx: ev.x,
          fy: ev.y,
          accent: '#ffae00',
        });
        for (const b of ev.blasted) {
          const cutA = Math.atan2(b.y - ev.y, b.x - ev.x);
          spawnSlicedGhost(fx, b.x, b.y, cutA, '#ff235d');
          spawnParticles(fx, b.x, b.y, '#ff336a', 14, 340, 5.5);
          spawnRing(fx, b.x, b.y, '#fff5b0', 74, 0.32, 4);
        }
        spawnMangaSlam(fx, {
          text: getShockwaveFloater(ev.blasted.length),
          x: cx,
          y: slamY,
          size: 86,
          color: '#fff9d6',
          accent: '#ff8a00',
          angle: -0.07,
          dur: 0.78,
        });
        triggerSpeedlines(fx, 1.15, '#ffd95a');
        fx.hitstop = Math.max(fx.hitstop, 0.08);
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
      }
    } else if (ev.type === 'wall') {
      const ang = Math.atan2(ev.y, ev.x);
      spawnWallFlash(fx, ang);
      triggerSquash(fx, ang, 1.0);
      // 撞壁方向性重击：沿圆壁外法线狠砸一下镜头
      addDirectionalKick(fx, Math.cos(ang), Math.sin(ang), 14);
      spawnDirectionalSparks(fx, ev.x, ev.y, ang + Math.PI, '#8ef8ff', 11, 240, 1.05);
      playSfx('wall', 0.58);
    } else if (ev.type === 'ghost_spawn') {
      spawnRing(fx, ev.x, ev.y, '#ff4678', 64, 0.42, 3.5);
      if (state.collectedCount === 3 || state.collectedCount === 6 || state.collectedCount === 10) {
        triggerSpeedlines(fx, 0.85, '#ff3a6c');
        triggerChromatic(fx, 0.55);
      }
      playSfx('spawn', 0.52);
    } else if (ev.type === 'graze') {
      // 极限擦弹：拉出玩家 ↔ 影子锯齿高压电弧 + 瞬时色散 + 砸屏字
      if (ev.px != null && ev.gx != null) {
        spawnGrazeArc(fx, ev.px, ev.py, ev.gx, ev.gy);
      }
      spawnParticles(fx, ev.x, ev.y, '#6cf3ff', 18, 340, 5.2);
      spawnRing(fx, ev.x, ev.y, '#6cf3ff', 76, 0.28, 4.2);
      triggerChromatic(fx, 0.55);
      triggerZoomPunch(fx, 0.04);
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
      triggerSpeedlines(fx, 0.9, '#6cf3ff');
      fx.shake = Math.max(fx.shake, 9);
      fx.hitstop = Math.max(fx.hitstop, 0.058);
      playGrazeStep(ev.streak);
      vibrate('light');
    } else if (ev.type === 'death') {
      // 死亡斩断：重磅黑白反色冲击帧 + 满格色散 + 血红尖锐炸裂 + 镜头推进特写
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
      spawnParticles(fx, ev.x, ev.y, '#ff2662', 44, 520, 7.2);
      spawnParticles(fx, ev.x, ev.y, '#ffffff', 22, 380, 5.5);
      spawnRing(fx, ev.x, ev.y, '#ff3a6c', 195, 0.6, 7.5);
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
