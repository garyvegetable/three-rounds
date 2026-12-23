// 《三回合》高对比几何黑曜石 + 日漫冲击文字 + 抖音安全区自适应渲染器（纯 Canvas 2D）

import {
  ARENA_RADIUS,
  PLAYER_RADIUS,
  GHOST_RADIUS,
  TARGET_RADIUS,
  GHOST_WARMUP_SEC,
  BULLSEYE_DIST,
  OVERDRIVE_MAX_CHARGE,
  getAimChord,
  distPointToSegment,
} from './engine.js';
import {
  getRoundTaunt,
  getGuideHint,
  getDeathTaunt,
  getRestartLabel,
} from './copy.js';

export const DESIGN_W = 720;
export const DESIGN_H = 1560;
const FONT = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

export function computeSafeDesignBox(viewportW, viewportH, dpr, scale, ox, oy, snapshot, isDetail) {
  const fallback = isDetail
    ? { left: 40, top: 132, right: DESIGN_W - 40, bottom: DESIGN_H - 96 }
    : { left: 32, top: 140, right: DESIGN_W * 0.82, bottom: DESIGN_H * 0.77 };

  if (!snapshot || !snapshot.safeArea) return fallback;

  const sa = snapshot.safeArea;
  const toDesignX = (cssX) => (cssX * dpr - ox) / scale;
  const toDesignY = (cssY) => (cssY * dpr - oy) / scale;

  let left = Math.max(20, toDesignX(sa.left ?? 0));
  let top = Math.max(40, toDesignY(sa.top ?? 0));
  let right = Math.min(DESIGN_W - 20, toDesignX(sa.right ?? viewportW));
  let bottom = Math.min(DESIGN_H - 40, toDesignY(sa.bottom ?? viewportH));

  if (Array.isArray(snapshot.avoidAreas)) {
    for (const av of snapshot.avoidAreas) {
      if (!av) continue;
      const al = toDesignX(av.left ?? 0);
      const at = toDesignY(av.top ?? 0);
      const ar = toDesignX(av.right ?? 0);
      const ab = toDesignY(av.bottom ?? 0);
      // 仅对贴边大避让区收缩安全框
      if (ab > bottom - 80 && at > DESIGN_H * 0.72 && ar - al > DESIGN_W * 0.5) {
        bottom = Math.min(bottom, at - 12);
      }
      if (ar > right - 40 && al > DESIGN_W * 0.72 && ab - at > DESIGN_H * 0.35) {
        right = Math.min(right, al - 12);
      }
    }
  }

  if (right - left < 300 || bottom - top < 520) return fallback;
  return { left, top, right, bottom };
}

export function buildArenaLayout(safeBox, isDetail) {
  const box = safeBox || { left: 36, top: 136, right: DESIGN_W - 36, bottom: DESIGN_H - 96 };
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  const cx = (box.left + box.right) * 0.5;

  const topReserve = isDetail ? 268 : 230;
  const bottomReserve = isDetail ? 156 : 128;
  const availW = Math.max(240, w - 28);
  const availH = Math.max(240, h - topReserve - bottomReserve);
  const arenaScale = Math.min(1, availW / (ARENA_RADIUS * 2 + 24), availH / (ARENA_RADIUS * 2 + 24));
  const arenaR = ARENA_RADIUS * arenaScale;
  const arenaCy = box.top + topReserve + availH * 0.5;

  // 详情页顶部「无尽 / 今日同序」切换胶囊（严格位于安全区内，宽>=210 高>=88/易点）
  const pillW = Math.min(220, w * 0.42);
  const pillH = 62;
  const modePillY = box.top + 8;
  const endlessBtn = isDetail
    ? { x: cx - pillW - 10, y: modePillY, w: pillW, h: pillH }
    : null;
  const dailyBtn = isDetail
    ? { x: cx + 10, y: modePillY, w: pillW, h: pillH }
    : null;

  return {
    box,
    isDetail,
    w,
    h,
    arenaCx: cx,
    arenaCy,
    arenaScale,
    arenaR,
    hudTop: isDetail ? modePillY + pillH + 14 : box.top + 6,
    slamY: Math.min(box.bottom - 52, arenaCy + arenaR + 82),
    endlessBtn,
    dailyBtn,
  };
}

export function hitTestRect(pt, rect) {
  if (!pt || !rect) return false;
  return pt.x >= rect.x && pt.x <= rect.x + rect.w && pt.y >= rect.y && pt.y <= rect.y + rect.h;
}

export function createFxState() {
  return {
    particles: [],
    rings: [],
    floaters: [],
    wallFlashes: [],
    mangaSlams: [],
    speedlines: 0,
    speedlineColor: '#ffffff',
    tauntPopAge: 0,
    lastTauntText: '',
    shake: 0,
    hitstop: 0,
    screenFlash: 0,
    flashColor: '#ffffff',
    deathAge: 0,
    tapRipples: [],
  };
}

export function spawnParticles(fx, x, y, color, count = 16, speed = 260, size = 5) {
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const spd = speed * (0.45 + Math.random() * 0.85);
    fx.particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      size: size * (0.6 + Math.random() * 0.7),
      life: 0.35 + Math.random() * 0.32,
      maxLife: 0.67,
      color,
    });
  }
}

export function spawnRing(fx, x, y, color, maxR = 76, dur = 0.34, width = 4) {
  fx.rings.push({ x, y, color, r: 8, maxR, age: 0, dur, width });
}

export function spawnFloater(fx, x, y, text, color = '#7af8ff', size = 28) {
  fx.floaters.push({ x, y, text, color, size, age: 0, dur: 0.85 });
}

export function spawnWallFlash(fx, angle) {
  fx.wallFlashes.push({ angle, age: 0, dur: 0.32 });
}

export function spawnTapRipple(fx, x, y) {
  fx.tapRipples.push({ x, y, age: 0, dur: 0.28 });
}

export function spawnMangaSlam(
  fx,
  {
    text,
    x = DESIGN_W * 0.5,
    y = DESIGN_H * 0.75,
    size = 86,
    color = '#ffffff',
    accent = '#ff235d',
    angle = -0.09,
    dur = 0.7,
    kind = 'impact',
  }
) {
  if (fx.mangaSlams.length >= 2) fx.mangaSlams.shift();
  fx.mangaSlams.push({ text, x, y, size, color, accent, angle, age: 0, dur, kind });
}

export function triggerSpeedlines(fx, strength = 1, color = '#ffffff') {
  fx.speedlines = Math.max(fx.speedlines, strength);
  fx.speedlineColor = color;
}

export function updateFx(fx, dt, isGameover) {
  if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - dt * 42);
  if (fx.screenFlash > 0) fx.screenFlash = Math.max(0, fx.screenFlash - dt * 3.4);
  if (fx.speedlines > 0) fx.speedlines = Math.max(0, fx.speedlines - dt * (isGameover ? 1.1 : 2.6));
  fx.tauntPopAge += dt;
  if (isGameover) fx.deathAge += dt;

  for (let i = fx.mangaSlams.length - 1; i >= 0; i--) {
    const m = fx.mangaSlams[i];
    m.age += dt;
    if (m.age >= m.dur) fx.mangaSlams.splice(i, 1);
  }

  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.pow(0.08, dt);
    p.vy *= Math.pow(0.08, dt);
    p.life -= dt;
    if (p.life <= 0) fx.particles.splice(i, 1);
  }

  for (let i = fx.rings.length - 1; i >= 0; i--) {
    const r = fx.rings[i];
    r.age += dt;
    if (r.age >= r.dur) fx.rings.splice(i, 1);
  }

  for (let i = fx.floaters.length - 1; i >= 0; i--) {
    const f = fx.floaters[i];
    f.age += dt;
    f.y -= 54 * dt;
    if (f.age >= f.dur) fx.floaters.splice(i, 1);
  }

  for (let i = fx.wallFlashes.length - 1; i >= 0; i--) {
    const w = fx.wallFlashes[i];
    w.age += dt;
    if (w.age >= w.dur) fx.wallFlashes.splice(i, 1);
  }

  for (let i = fx.tapRipples.length - 1; i >= 0; i--) {
    const tr = fx.tapRipples[i];
    tr.age += dt;
    if (tr.age >= tr.dur) fx.tapRipples.splice(i, 1);
  }
}

function mangaSlamScale(age, fromScale = 2.45) {
  if (age < 0.08) {
    const k = age / 0.08;
    return fromScale + (0.9 - fromScale) * (k * k);
  }
  if (age < 0.16) {
    const k = (age - 0.08) / 0.08;
    return 0.9 + 0.18 * Math.sin(k * Math.PI * 0.5);
  }
  if (age < 0.24) {
    const k = (age - 0.16) / 0.08;
    return 1.08 - 0.08 * k;
  }
  return 1.0;
}

function drawMangaSpeedlines(ctx, cx, cy, arenaR, intensity, color = '#ffffff', seedPhase = 0) {
  if (intensity <= 0.01) return;
  const count = 40;
  const outerR = Math.hypot(DESIGN_W, DESIGN_H) * 0.72;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.globalAlpha = Math.min(0.85, intensity * 0.55);
  for (let i = 0; i < count; i++) {
    const baseA = (Math.PI * 2 * i) / count + ((i % 3) - 1) * 0.018;
    const jitter = Math.sin(i * 19.3 + seedPhase * 18) * 0.5 + 0.5;
    const innerR = arenaR + 24 + jitter * 110;
    const spread = 0.008 + jitter * 0.018;
    ctx.beginPath();
    ctx.moveTo(Math.cos(baseA) * innerR, Math.sin(baseA) * innerR);
    ctx.lineTo(Math.cos(baseA - spread) * outerR, Math.sin(baseA - spread) * outerR);
    ctx.lineTo(Math.cos(baseA + spread) * outerR, Math.sin(baseA + spread) * outerR);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawMangaBannerText(ctx, text, x, y, opts) {
  const {
    size = 76,
    color = '#ffffff',
    accent = '#ff235d',
    angle = -0.075,
    scale = 1,
    alpha = 1,
    jitter = 0,
    withSlashBar = true,
    maxWidth = DESIGN_W - 72,
  } = opts;

  ctx.save();
  const jx = jitter > 0 ? (Math.random() - 0.5) * jitter * 2 : 0;
  const jy = jitter > 0 ? (Math.random() - 0.5) * jitter * 2 : 0;
  ctx.translate(x + jx, y + jy);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  ctx.font = `italic 900 ${size}px ${FONT}`;
  const rawW = ctx.measureText(text).width;
  const barW = rawW + 72;
  const fit = barW > maxWidth ? maxWidth / barW : 1;
  if (fit < 1) ctx.scale(fit, fit);

  const barH = size * 1.06;

  if (withSlashBar) {
    const skew = 20;
    ctx.fillStyle = '#05060c';
    ctx.beginPath();
    ctx.moveTo(-barW * 0.5 + skew + 8, -barH * 0.5 + 10);
    ctx.lineTo(barW * 0.5 + skew + 8, -barH * 0.5 + 10);
    ctx.lineTo(barW * 0.5 - skew + 8, barH * 0.5 + 10);
    ctx.lineTo(-barW * 0.5 - skew + 8, barH * 0.5 + 10);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-barW * 0.5 + skew, -barH * 0.5);
    ctx.lineTo(barW * 0.5 + skew, -barH * 0.5);
    ctx.lineTo(barW * 0.5 - skew, barH * 0.5);
    ctx.lineTo(-barW * 0.5 - skew, barH * 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#05060c';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'miter';
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.42)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-barW * 0.52, barH * 0.25);
    ctx.lineTo(barW * 0.56, -barH * 0.32);
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 3;

  ctx.fillStyle = '#05060c';
  ctx.fillText(text, 7, 9);

  ctx.strokeStyle = '#05060c';
  ctx.lineWidth = Math.max(10, size * 0.18);
  ctx.strokeText(text, 0, 0);

  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawDetailModeBar(ctx, layout, state, archive) {
  if (!layout.isDetail || !layout.endlessBtn || !layout.dailyBtn) return;

  const drawPill = (rect, label, active, accent) => {
    ctx.save();
    ctx.fillStyle = active ? accent : 'rgba(24, 30, 56, 0.85)';
    ctx.strokeStyle = active ? '#ffffff' : 'rgba(130, 175, 255, 0.35)';
    ctx.lineWidth = active ? 3 : 2;
    ctx.beginPath();
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 16);
    ctx.fill();
    ctx.stroke();

    ctx.font = `900 24px ${FONT}`;
    ctx.fillStyle = active ? '#ffffff' : 'rgba(205, 220, 255, 0.78)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, rect.x + rect.w * 0.5, rect.y + rect.h * 0.5);
    ctx.restore();
  };

  drawPill(layout.endlessBtn, '无尽挑战', state.mode === 'endless', '#ff235d');
  const dailySub = archive && archive.dailyBestRounds > 0 ? `今日同序 · ${archive.dailyBestRounds}回` : '今日同序';
  drawPill(layout.dailyBtn, dailySub, state.mode === 'daily', '#e68a00');
}

export function renderGame(ctx, state, fx, layout, opts = {}) {
  const bestRounds = opts.bestRounds || 0;
  const archive = opts.archive || null;
  const bulletTime = Boolean(opts.bulletTime);
  const cx = layout.arenaCx;
  const cy = layout.arenaCy;
  const arenaScale = layout.arenaScale;
  const isDead = state.phase === 'gameover';
  const isOverdrive = state.overdriveReady || state.player.overdriveActive;

  // 1. 深空黑曜石背景（铺满全屏 720×1560）
  const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, DESIGN_H * 0.76);
  bg.addColorStop(0, bulletTime ? '#10243a' : isOverdrive ? '#261b0b' : '#13162a');
  bg.addColorStop(0.55, '#0a0c18');
  bg.addColorStop(1, '#05060c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);

  // 1.5 日漫外围放射集中速度线
  const baseDeathLines = isDead ? 0.26 : 0;
  drawMangaSpeedlines(
    ctx,
    cx,
    cy,
    layout.arenaR,
    Math.max(fx.speedlines, baseDeathLines),
    fx.speedlines > baseDeathLines ? fx.speedlineColor : '#ff235d',
    state.elapsed
  );

  const sx = fx.shake > 0 ? (Math.random() - 0.5) * fx.shake * 2 : 0;
  const sy = fx.shake > 0 ? (Math.random() - 0.5) * fx.shake * 2 : 0;

  ctx.save();
  ctx.translate(cx + sx, cy + sy);
  ctx.scale(arenaScale, arenaScale);

  // 2. 竞技场圆盘底色 + 精密刻度线
  const arenaGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, ARENA_RADIUS);
  arenaGrad.addColorStop(0, isDead ? '#1c1122' : bulletTime ? '#0e2236' : '#11162b');
  arenaGrad.addColorStop(0.85, '#0b0e1e');
  arenaGrad.addColorStop(1, '#070914');
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = arenaGrad;
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = bulletTime ? 'rgba(100, 232, 255, 0.16)' : 'rgba(130, 165, 255, 0.08)';
  ctx.lineWidth = 1.5;
  for (const frac of [0.35, 0.68]) {
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_RADIUS * frac, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-ARENA_RADIUS, 0);
  ctx.lineTo(ARENA_RADIUS, 0);
  ctx.moveTo(0, -ARENA_RADIUS);
  ctx.lineTo(0, ARENA_RADIUS);
  ctx.stroke();
  ctx.restore();

  // 3. 历史切弦星图（被斩碎的轨迹用淡金虚痕表示，杀手红线高亮）
  const killerId = state.deathInfo ? state.deathInfo.killerId : -1;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS - 2, 0, Math.PI * 2);
  ctx.clip();

  for (let i = 0; i < state.chordsHistory.length; i++) {
    const ch = state.chordsHistory[i];
    if (ch.slain && !isDead) continue;
    const isKiller = isDead && ch.id === killerId;
    ctx.beginPath();
    ctx.moveTo(ch.ax, ch.ay);
    ctx.lineTo(ch.bx, ch.by);
    if (isKiller) {
      ctx.strokeStyle = 'rgba(255, 58, 108, 0.92)';
      ctx.lineWidth = 4.5;
      ctx.shadowColor = '#ff2a68';
      ctx.shadowBlur = 18;
    } else if (ch.slain) {
      ctx.strokeStyle = 'rgba(255, 217, 90, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.shadowBlur = 0;
    } else if (isDead) {
      ctx.strokeStyle = 'rgba(255, 92, 138, 0.36)';
      ctx.lineWidth = 2;
      ctx.shadowBlur = 0;
    } else {
      ctx.strokeStyle = 'rgba(255, 76, 126, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.shadowBlur = 0;
    }
    ctx.stroke();
  }
  ctx.restore();

  // 4. 拔刀两拍：定锚后的实时激光扫射瞄准线
  const p = state.player;
  let targetLocked = false;
  let targetBullseye = false;
  if (!isDead && p.mode === 'aim') {
    const chord = getAimChord(p);
    const dLine = distPointToSegment(
      state.target.x,
      state.target.y,
      p.x,
      p.y,
      chord.endX,
      chord.endY
    );
    targetLocked = dLine <= PLAYER_RADIUS + TARGET_RADIUS + 4;
    targetBullseye = dLine <= BULLSEYE_DIST;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(chord.endX, chord.endY);
    if (state.overdriveReady) {
      ctx.strokeStyle = '#ffe97a';
      ctx.lineWidth = 6.5;
      ctx.shadowColor = '#ff9d00';
      ctx.shadowBlur = 24;
    } else if (targetBullseye) {
      ctx.strokeStyle = '#fff5b0';
      ctx.lineWidth = 5.5;
      ctx.shadowColor = '#ffd23f';
      ctx.shadowBlur = 22;
    } else if (targetLocked) {
      ctx.strokeStyle = '#ffd95a';
      ctx.lineWidth = 4;
      ctx.shadowColor = '#ffbe2e';
      ctx.shadowBlur = 16;
    } else {
      ctx.strokeStyle = bulletTime ? '#8ef8ff' : 'rgba(116, 240, 255, 0.85)';
      ctx.lineWidth = bulletTime ? 3.2 : 2.6;
      ctx.shadowColor = '#4de8ff';
      ctx.shadowBlur = 10;
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(chord.endX, chord.endY, targetLocked || state.overdriveReady ? 9 : 6, 0, Math.PI * 2);
    ctx.fillStyle = state.overdriveReady || targetLocked ? '#ffd95a' : '#74f0ff';
    ctx.fill();

    const lockR = PLAYER_RADIUS + 9 + Math.sin(p.aimAge * 18) * 2.2;
    ctx.strokeStyle = state.overdriveReady ? '#ffd23f' : targetLocked ? '#ffd95a' : '#74f0ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, lockR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 5. 点击水波
  for (const tr of fx.tapRipples) {
    const k = tr.age / tr.dur;
    ctx.save();
    ctx.strokeStyle = `rgba(130, 240, 255, ${(1 - k) * 0.7})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(tr.x, tr.y, 10 + k * 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 6. 金色能量核
  if (!isDead) {
    const tgt = state.target;
    const pulse = 1 + Math.sin(tgt.pulse) * 0.12;
    const spin = state.elapsed * 2.1;

    const wave = (state.elapsed * 1.4) % 1;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 214, 72, ${(1 - wave) * 0.55})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(tgt.x, tgt.y, TARGET_RADIUS + wave * 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(tgt.x, tgt.y);
    ctx.rotate(spin);
    ctx.scale(pulse, pulse);
    ctx.shadowColor = '#ffbe2e';
    ctx.shadowBlur = 22;
    ctx.fillStyle = '#ffd95a';
    ctx.beginPath();
    ctx.moveTo(0, -TARGET_RADIUS);
    ctx.lineTo(TARGET_RADIUS * 0.88, 0);
    ctx.lineTo(0, TARGET_RADIUS);
    ctx.lineTo(-TARGET_RADIUS * 0.88, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff9d6';
    ctx.beginPath();
    ctx.moveTo(0, -TARGET_RADIUS * 0.45);
    ctx.lineTo(TARGET_RADIUS * 0.4, 0);
    ctx.lineTo(0, TARGET_RADIUS * 0.45);
    ctx.lineTo(-TARGET_RADIUS * 0.4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (targetLocked) {
      ctx.save();
      ctx.strokeStyle = targetBullseye ? '#ffffff' : '#ffd95a';
      ctx.lineWidth = targetBullseye ? 3.2 : 2.2;
      ctx.beginPath();
      ctx.arc(tgt.x, tgt.y, TARGET_RADIUS + 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 7. 猩红影子
  for (const g of state.ghosts) {
    const warmupRatio = Math.min(1, g.age / GHOST_WARMUP_SEC);
    const isKiller = isDead && g.id === killerId;

    if (!g.armed && g.chord) {
      ctx.save();
      ctx.setLineDash([6, 8]);
      ctx.strokeStyle = `rgba(255, 64, 112, ${0.25 + warmupRatio * 0.4})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(g.chord.ax, g.chord.ay);
      ctx.lineTo(g.chord.bx, g.chord.by);
      ctx.stroke();
      ctx.restore();
    }

    if (g.trail.length > 1) {
      ctx.save();
      for (let i = 1; i < g.trail.length; i++) {
        const a = g.trail[i - 1];
        const b = g.trail[i];
        const frac = i / g.trail.length;
        ctx.strokeStyle = g.armed
          ? `rgba(255, 48, 102, ${frac * (g.dashing ? 0.78 : 0.35)})`
          : `rgba(255, 110, 148, ${frac * 0.25})`;
        ctx.lineWidth = (g.dashing ? GHOST_RADIUS * 1.45 : GHOST_RADIUS * 0.9) * frac;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    const alpha = g.armed ? 1 : 0.32 + warmupRatio * 0.45;
    ctx.globalAlpha = alpha;
    if (g.armed || isKiller) {
      ctx.shadowColor = isKiller ? '#ffffff' : '#ff235d';
      ctx.shadowBlur = isKiller ? 28 : g.dashing ? 20 : 12;
    }
    ctx.fillStyle = isKiller ? '#ff1755' : g.dashing ? '#ff336a' : '#d9285a';
    ctx.beginPath();
    ctx.arc(g.x, g.y, isKiller ? GHOST_RADIUS + 3 : GHOST_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isKiller ? '#ffffff' : '#ffd0dc';
    ctx.beginPath();
    ctx.arc(g.x, g.y, GHOST_RADIUS * 0.4, 0, Math.PI * 2);
    ctx.fill();

    if (g.armed && g.state === 'aim') {
      ctx.strokeStyle = '#ff98b5';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(g.x, g.y, GHOST_RADIUS + 7 + Math.sin(g.age * 24) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (!g.armed) {
      ctx.strokeStyle = '#ff6b93';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(g.x, g.y, GHOST_RADIUS + (1 - warmupRatio) * 20, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 8. 玩家白球 / 炽金暴走剑刃与拖尾
  if (p.trail.length > 1) {
    ctx.save();
    for (let i = 1; i < p.trail.length; i++) {
      const a = p.trail[i - 1];
      const b = p.trail[i];
      const frac = i / p.trail.length;
      const goldTrail = b.overdrive || isOverdrive;
      ctx.strokeStyle = goldTrail
        ? `rgba(255, 214, 72, ${frac * 0.95})`
        : p.mode === 'dash'
          ? `rgba(128, 245, 255, ${frac * 0.85})`
          : `rgba(215, 242, 255, ${frac * 0.42})`;
      ctx.lineWidth = (goldTrail ? PLAYER_RADIUS * 2.1 : p.mode === 'dash' ? PLAYER_RADIUS * 1.6 : PLAYER_RADIUS * 1.0) * frac;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.shadowColor = isDead ? '#ff3a6c' : isOverdrive ? '#ffae00' : '#6cf3ff';
  ctx.shadowBlur = isOverdrive ? 30 : p.mode === 'dash' ? 26 : 16;
  ctx.fillStyle = isOverdrive ? '#fff29c' : '#ffffff';
  ctx.beginPath();
  ctx.arc(p.x, p.y, isOverdrive ? PLAYER_RADIUS + 2.5 : PLAYER_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 9. 竞技场外框 + 3 格斩影充能外弧槽 + 撞壁弧光
  ctx.save();
  ctx.strokeStyle = isDead
    ? 'rgba(255, 66, 114, 0.7)'
    : isOverdrive
      ? 'rgba(255, 214, 72, 0.95)'
      : 'rgba(130, 224, 255, 0.45)';
  ctx.lineWidth = isOverdrive ? 5.5 : 4;
  ctx.shadowColor = isDead ? '#ff2a68' : isOverdrive ? '#ffae00' : '#4de8ff';
  ctx.shadowBlur = isOverdrive ? 20 : 14;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 3 格斩影暴走充能外弧（围绕圆盘外侧 10px，直观不占版面）
  if (!isDead) {
    const segRadius = ARENA_RADIUS + 11;
    const gap = 0.14;
    const segSpan = (Math.PI * 2) / OVERDRIVE_MAX_CHARGE - gap;
    for (let i = 0; i < OVERDRIVE_MAX_CHARGE; i++) {
      const startA = -Math.PI * 0.5 + i * ((Math.PI * 2) / OVERDRIVE_MAX_CHARGE) + gap * 0.5;
      const filled = isOverdrive || i < state.overdriveCharge;
      ctx.save();
      ctx.strokeStyle = filled
        ? isOverdrive
          ? '#fff3a0'
          : '#ffd23f'
        : 'rgba(140, 175, 230, 0.18)';
      ctx.lineWidth = filled ? 5 : 3;
      ctx.lineCap = 'round';
      if (filled) {
        ctx.shadowColor = '#ffaa00';
        ctx.shadowBlur = isOverdrive ? 16 : 8;
      }
      ctx.beginPath();
      ctx.arc(0, 0, segRadius, startA, startA + segSpan);
      ctx.stroke();
      ctx.restore();
    }
  }

  for (const wf of fx.wallFlashes) {
    const k = wf.age / wf.dur;
    const span = 0.18 + k * 0.45;
    ctx.save();
    ctx.strokeStyle = `rgba(170, 250, 255, ${(1 - k) * 0.95})`;
    ctx.lineWidth = 7 * (1 - k * 0.5);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_RADIUS, wf.angle - span, wf.angle + span);
    ctx.stroke();
    ctx.restore();
  }

  // 10. 冲击波、粒子、飘字
  for (const r of fx.rings) {
    const k = r.age / r.dur;
    ctx.save();
    ctx.strokeStyle = r.color;
    ctx.globalAlpha = Math.max(0, 1 - k);
    ctx.lineWidth = Math.max(1, r.width * (1 - k * 0.6));
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r + (r.maxR - r.r) * k, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const pt of fx.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (isDead && state.deathInfo) {
    const d = state.deathInfo;
    const pulse = 1 + Math.sin(fx.deathAge * 7) * 0.15;
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(d.x, d.y, 26 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const f of fx.floaters) {
    const k = f.age / f.dur;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - Math.pow(k, 1.8));
    ctx.font = `900 ${f.size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  }

  ctx.restore(); // 结束场地坐标系

  // 详情页顶部模式胶囊（安全区内）
  drawDetailModeBar(ctx, layout, state, archive);

  // 11. 顶部日漫风巨型 HUD（适配安全区，Feed 绝不撞右侧与底部宿主栏）
  const maxBannerW = Math.max(260, layout.w - 36);
  if (!isDead) {
    const rounds = state.collectedCount;
    const taunt = isOverdrive ? '暴走就绪 · 下一刀斩碎影子！' : getRoundTaunt(rounds);
    if (fx.lastTauntText !== taunt) {
      fx.lastTauntText = taunt;
      fx.tauntPopAge = 0;
    }

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    const numY = layout.hudTop + 48;
    const numScale = fx.tauntPopAge < 0.24 ? mangaSlamScale(fx.tauntPopAge, 1.32) : 1;
    ctx.save();
    ctx.translate(cx, numY);
    ctx.rotate(-0.04);
    ctx.scale(numScale, numScale);
    ctx.font = `italic 900 ${layout.isDetail ? 96 : 86}px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'miter';
    ctx.fillStyle = '#05060c';
    ctx.fillText(`${rounds}`, 6, 8);
    ctx.strokeStyle = '#05060c';
    ctx.lineWidth = 13;
    ctx.strokeText(`${rounds}`, 0, 0);
    ctx.fillStyle = isOverdrive ? '#ffe268' : rounds > 0 ? '#ff3a6c' : '#ffffff';
    ctx.shadowColor = isOverdrive ? 'rgba(255,190,40,0.6)' : rounds > 0 ? 'rgba(255,46,104,0.5)' : 'rgba(110,235,255,0.35)';
    ctx.shadowBlur = 18;
    ctx.fillText(`${rounds}`, 0, 0);
    ctx.restore();

    const tScale = mangaSlamScale(fx.tauntPopAge, 1.16);
    const tJitter = fx.tauntPopAge < 0.16 ? 3.5 * (1 - fx.tauntPopAge / 0.16) : 0;
    drawMangaBannerText(ctx, taunt, cx, layout.hudTop + 132, {
      size: taunt.length > 13 ? 32 : 40,
      color: '#ffffff',
      accent: isOverdrive ? '#e68a00' : rounds >= 10 ? '#ffb81c' : rounds >= 3 ? '#ff235d' : '#1f2647',
      angle: -0.025,
      scale: tScale,
      jitter: tJitter,
      withSlashBar: true,
      maxWidth: maxBannerW,
    });

    ctx.shadowBlur = 0;
    ctx.font = `700 20px ${FONT}`;
    ctx.fillStyle = bulletTime ? '#8ef8ff' : 'rgba(140, 236, 255, 0.78)';
    const sub = bulletTime
      ? '⚡ 子弹时间微调中 · 松手斩出'
      : `得分 ${state.score}  ·  穿心 ${state.bullseyeCount}  ·  斩影 ${state.slayCount}`;
    ctx.fillText(sub, cx, layout.hudTop + 186);

    const hint = getGuideHint(state.collectedCount, p.mode);
    if (hint) {
      if (state.collectedCount === 0) {
        const blink = 0.74 + 0.26 * Math.sin(state.elapsed * 5.0);
        drawMangaBannerText(ctx, hint, cx, layout.slamY, {
          size: 36,
          color: p.mode === 'aim' ? (targetLocked ? '#fff5b0' : '#74f0ff') : '#ffd95a',
          accent: '#151a33',
          angle: -0.025,
          alpha: blink,
          withSlashBar: true,
          maxWidth: maxBannerW,
        });
      } else {
        drawMangaBannerText(ctx, hint, cx, layout.slamY, {
          size: 34,
          color: '#ffffff',
          accent: '#ff235d',
          angle: -0.03,
          withSlashBar: true,
          maxWidth: maxBannerW,
        });
      }
    } else if (layout.isDetail && p.mode === 'aim' && !bulletTime && state.collectedCount < 4) {
      ctx.font = `700 22px ${FONT}`;
      ctx.fillStyle = 'rgba(150, 238, 255, 0.75)';
      ctx.fillText('详情特技：按住屏幕进子弹时间微调，松手出刀', cx, layout.slamY + 12);
    }
    ctx.restore();
  } else if (state.deathInfo) {
    // 12. 死亡定格漫画斩页
    const d = state.deathInfo;
    const taunt = getDeathTaunt(d);
    const slamS = mangaSlamScale(fx.deathAge, 2.35);
    const slamJ = fx.deathAge < 0.22 ? 8 * (1 - fx.deathAge / 0.22) : 0;

    const splitIdx = taunt.search(/[，。！？]/);
    const hasTwoLines = splitIdx > 0 && splitIdx < taunt.length - 1;
    if (hasTwoLines) {
      const line1 = taunt.slice(0, splitIdx + 1);
      const line2 = taunt.slice(splitIdx + 1);
      drawMangaBannerText(ctx, line1, cx - 12, layout.hudTop + 44, {
        size: 46,
        color: '#ffffff',
        accent: '#ff1f5a',
        angle: -0.05,
        scale: slamS,
        jitter: slamJ,
        withSlashBar: true,
        maxWidth: maxBannerW,
      });
      drawMangaBannerText(ctx, line2, cx + 12, layout.hudTop + 112, {
        size: 48,
        color: '#ffe869',
        accent: '#0d1020',
        angle: 0.032,
        scale: fx.deathAge > 0.06 ? mangaSlamScale(fx.deathAge - 0.06, 2.2) : 0.01,
        jitter: slamJ,
        withSlashBar: true,
        maxWidth: maxBannerW,
      });
    } else {
      drawMangaBannerText(ctx, taunt, cx, layout.hudTop + 76, {
        size: 50,
        color: '#ffffff',
        accent: '#ff1f5a',
        angle: -0.045,
        scale: slamS,
        jitter: slamJ,
        withSlashBar: true,
        maxWidth: maxBannerW,
      });
    }

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `800 25px ${FONT}`;
    ctx.fillStyle = '#f2f7ff';
    const recordLabel = d.mode === 'daily' ? `今日最高 ${archive ? archive.dailyBestRounds : bestRounds} 回合` : `最高 ${bestRounds} 回合`;
    ctx.fillText(
      `活了 ${d.totalGhosts} 回合  ·  斩影 ${d.slayCount || 0}  ·  ${recordLabel}`,
      cx,
      layout.hudTop + 170
    );

    ctx.font = `700 21px ${FONT}`;
    ctx.fillStyle = 'rgba(255, 217, 90, 0.88)';
    ctx.fillText(
      `${d.mode === 'daily' ? `[今日同序 ${d.dateKey}]  ` : ''}得分 ${d.score}  ·  穿心 ${d.bullseyeCount || 0}  ·  擦弹 ${d.grazeCount}`,
      cx,
      layout.hudTop + 206
    );

    if (fx.deathAge >= 0.4) {
      const btnAge = fx.deathAge - 0.4;
      const pulse = 1 + 0.035 * Math.sin(btnAge * 6);
      drawMangaBannerText(ctx, getRestartLabel(d.totalGhosts), cx, layout.slamY, {
        size: 38,
        color: '#ffffff',
        accent: '#ff235d',
        angle: -0.025,
        scale: mangaSlamScale(btnAge, 1.6) * pulse,
        withSlashBar: true,
        maxWidth: Math.min(440, maxBannerW),
      });
    }
    ctx.restore();
  }

  // 13. 局内巨型日漫砸屏文字
  for (const m of fx.mangaSlams) {
    const k = m.age / m.dur;
    const sc = mangaSlamScale(m.age, 2.6);
    const outAlpha = k > 0.72 ? Math.max(0, 1 - (k - 0.72) / 0.28) : 1;
    const slideX = k > 0.72 ? ((k - 0.72) / 0.28) * 140 * (m.angle < 0 ? 1 : -1) : 0;
    const jit = m.age < 0.18 ? 7 * (1 - m.age / 0.18) : 0;
    drawMangaBannerText(ctx, m.text, m.x + slideX, m.y, {
      size: m.size,
      color: m.color,
      accent: m.accent,
      angle: m.angle,
      scale: sc,
      alpha: outAlpha,
      jitter: jit,
      withSlashBar: true,
      maxWidth: maxBannerW,
    });
  }

  if (fx.screenFlash > 0) {
    ctx.save();
    ctx.fillStyle = fx.flashColor;
    ctx.globalAlpha = fx.screenFlash * 0.24;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
    ctx.restore();
  }
}
