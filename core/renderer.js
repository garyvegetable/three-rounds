// 《三回合》高对比日漫一闪打击感 + 128 BPM 活舞台 + 抖音安全区自适应渲染器（纯 Canvas 2D）

import {
  ARENA_RADIUS,
  PLAYER_RADIUS,
  GHOST_RADIUS,
  TARGET_RADIUS,
  GHOST_WARMUP_SEC,
  BULLSEYE_DIST,
  OVERDRIVE_MAX_CHARGE,
  OVERDRIVE_SHOCKWAVE_RADIUS,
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
const BPM_PERIOD = 60 / 128; // 对应 128 BPM 脉冲底鼓

// 回合热度变天色板（0~2 冷静黑曜青蓝 → 3~5 猩红警戒 → 6~9 紫电超频 → 10+ 黑金日蚀）
const HEAT_THEMES = [
  {
    bgInner: '#13182e',
    bgMid: '#090c18',
    bgOuter: '#04050b',
    arenaInner: '#121830',
    ringRgb: '125, 224, 255',
    ringGlow: '#4de8ff',
    gridRgb: '125, 175, 255',
    emberColor: '#6cf3ff',
    emberRate: 0,
    rotSpeed: 0.04,
  },
  {
    bgInner: '#241122',
    bgMid: '#100814',
    bgOuter: '#06040a',
    arenaInner: '#1a1024',
    ringRgb: '255, 86, 134',
    ringGlow: '#ff2b68',
    gridRgb: '255, 102, 145',
    emberColor: '#ff497c',
    emberRate: 7,
    rotSpeed: 0.14,
  },
  {
    bgInner: '#201238',
    bgMid: '#0e081f',
    bgOuter: '#05040d',
    arenaInner: '#181034',
    ringRgb: '188, 118, 255',
    ringGlow: '#b85cff',
    gridRgb: '180, 128, 255',
    emberColor: '#cf8aff',
    emberRate: 13,
    rotSpeed: 0.28,
  },
  {
    bgInner: '#2c1c0b',
    bgMid: '#140c06',
    bgOuter: '#060404',
    arenaInner: '#20160d',
    ringRgb: '255, 212, 82',
    ringGlow: '#ffae1a',
    gridRgb: '255, 198, 92',
    emberColor: '#ffd659',
    emberRate: 20,
    rotSpeed: 0.42,
  },
];

export function getHeatTier(rounds) {
  if (rounds >= 10) return 3;
  if (rounds >= 6) return 2;
  if (rounds >= 3) return 1;
  return 0;
}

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

  const topReserve = isDetail ? 290 : 254;
  const bottomReserve = isDetail ? 156 : 128;
  const availW = Math.max(240, w - 28);
  const availH = Math.max(240, h - topReserve - bottomReserve);
  const arenaScale = Math.min(1, availW / (ARENA_RADIUS * 2 + 24), availH / (ARENA_RADIUS * 2 + 24));
  const arenaR = ARENA_RADIUS * arenaScale;
  const arenaCy = box.top + topReserve + availH * 0.5;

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
    slashTears: [], // 居合刀光撕裂弦
    dimensionSlashes: [], // 全屏次元乱斩交叉剑网
    slicedGhosts: [], // 拦腰斩断飞散的影子半壳
    grazeArcs: [], // 擦弹高压锯齿电弧
    afterimages: [], // 白球冲刺幻影切片
    embers: [], // 高热度背景飘浮火星
    aimSparks: [], // 定锚向心聚能吸光粒子
    impactFrame: null, // 黑白漫画一闪反色帧 { age, dur, ax, ay, bx, by, fx, fy, accent }
    chromatic: 0, // RGB 色散错位强度 (0~1)
    zoomPunch: 0, // 场地瞬时放大回弹
    kickX: 0, // 方向性镜头冲量 X
    kickY: 0, // 方向性镜头冲量 Y
    squashAmt: 0, // 撞壁压扁强度 (0~1)
    squashAngle: 0, // 撞壁法线角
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
    emberAccum: 0,
    aimSparkAccum: 0,
    afterimageAccum: 0,
  };
}

// 尖锐三角刀片火花粒子（彻底替代软圆点）
export function spawnParticles(fx, x, y, color, count = 16, speed = 280, size = 6) {
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const spd = speed * (0.45 + Math.random() * 0.95);
    const maxLife = 0.28 + Math.random() * 0.34;
    fx.particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      size: size * (0.7 + Math.random() * 0.8),
      life: maxLife,
      maxLife,
      color,
      sharp: true,
    });
  }
}

export function spawnDirectionalSparks(fx, x, y, dirAngle, color, count = 14, speed = 380, spread = 0.7) {
  for (let i = 0; i < count; i++) {
    const a = dirAngle + (Math.random() - 0.5) * spread * 2;
    const spd = speed * (0.5 + Math.random() * 0.9);
    const maxLife = 0.24 + Math.random() * 0.28;
    fx.particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      size: 5.5 + Math.random() * 4.5,
      life: maxLife,
      maxLife,
      color,
      sharp: true,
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
  fx.wallFlashes.push({ angle, age: 0, dur: 0.34 });
}

export function spawnTapRipple(fx, x, y) {
  fx.tapRipples.push({ x, y, age: 0, dur: 0.28 });
}

// 居合刀光撕裂弦：切出瞬间纯白高曝闪耀，随后沿弦撕开收缩
export function spawnSlashTear(fx, ax, ay, bx, by, opts = {}) {
  fx.slashTears.push({
    ax,
    ay,
    bx,
    by,
    color: opts.color || '#6cf3ff',
    coreColor: opts.coreColor || '#ffffff',
    width: opts.width || 16,
    age: 0,
    dur: opts.dur || 0.28,
    overdrive: Boolean(opts.overdrive),
  });
}

// 全屏次元乱斩交叉剑网（维吉尔次元斩风格：错峰拉爆贯穿整个竞技场的金白剑痕）
export function spawnDimensionSlashes(fx, originX, originY, targets = []) {
  const reach = ARENA_RADIUS * 1.45;
  // 1. 穿过每一只被清屏红影的精准斩线
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const ang =
      Math.hypot(t.x - originX, t.y - originY) > 12
        ? Math.atan2(t.y - originY, t.x - originX) + (i % 2 === 0 ? 0.35 : -0.35)
        : (Math.PI * i) / Math.max(1, targets.length);
    fx.dimensionSlashes.push({
      ax: t.x - Math.cos(ang) * reach,
      ay: t.y - Math.sin(ang) * reach,
      bx: t.x + Math.cos(ang) * reach,
      by: t.y + Math.sin(ang) * reach,
      delay: Math.min(0.12, i * 0.018),
      age: 0,
      dur: 0.44,
      width: 24,
      color: i % 2 === 0 ? '#ffd859' : '#ff3a72',
    });
  }
  // 2. 追加 6 道交错撕裂全屏的炽金巨斩（即便场上只有 1 只红影也要帅炸全屏！）
  const extraAngles = [-0.55, 0.42, -1.18, 1.05, 0.08, -0.88];
  for (let i = 0; i < extraAngles.length; i++) {
    const a = extraAngles[i];
    const shift = ((i % 3) - 1) * 78;
    const cx = originX * 0.35 + -Math.sin(a) * shift;
    const cy = originY * 0.35 + Math.cos(a) * shift;
    fx.dimensionSlashes.push({
      ax: cx - Math.cos(a) * reach,
      ay: cy - Math.sin(a) * reach,
      bx: cx + Math.cos(a) * reach,
      by: cy + Math.sin(a) * reach,
      delay: 0.015 * i,
      age: 0,
      dur: 0.48,
      width: i < 2 ? 30 : 20,
      color: i % 2 === 0 ? '#ffe57a' : '#ff2d68',
    });
  }
}

// 重口味日漫黑白一闪反色冲击帧（支持单刀一闪 & 全屏多道次元交叉斩！）
export function spawnImpactFrame(fx, opts = {}) {
  fx.impactFrame = {
    age: 0,
    dur: opts.dur || 0.062,
    ax: opts.ax ?? 0,
    ay: opts.ay ?? 0,
    bx: opts.bx ?? 0,
    by: opts.by ?? 0,
    hasSlash: opts.ax != null && opts.bx != null,
    multiSlash: Boolean(opts.multiSlash),
    fx: opts.fx ?? 0,
    fy: opts.fy ?? 0,
    accent: opts.accent || '#ff1f5a',
    invertBg: opts.invertBg !== false,
  };
}

// 影子拦腰斩成两半错位飞散
export function spawnSlicedGhost(fx, x, y, cutAngle, color = '#ff2863') {
  const nx = -Math.sin(cutAngle);
  const ny = Math.cos(cutAngle);
  for (const side of [-1, 1]) {
    fx.slicedGhosts.push({
      x: x + nx * side * 4,
      y: y + ny * side * 4,
      vx: nx * side * (170 + Math.random() * 80) + Math.cos(cutAngle) * 55,
      vy: ny * side * (170 + Math.random() * 80) + Math.sin(cutAngle) * 55,
      angle: cutAngle,
      vRot: side * (5.5 + Math.random() * 3.5),
      side,
      r: GHOST_RADIUS + 2,
      color,
      age: 0,
      dur: 0.56,
    });
  }
}

// 极限擦弹高压锯齿电弧（玩家 <-> 影子）
export function spawnGrazeArc(fx, x1, y1, x2, y2) {
  fx.grazeArcs.push({
    x1,
    y1,
    x2,
    y2,
    age: 0,
    dur: 0.24,
    seed: Math.random() * 100,
  });
}

export function addDirectionalKick(fx, dx, dy, strength = 14) {
  const len = Math.hypot(dx, dy) || 1;
  fx.kickX += (dx / len) * strength;
  fx.kickY += (dy / len) * strength;
}

export function triggerZoomPunch(fx, amount = 0.065) {
  fx.zoomPunch = Math.min(0.14, Math.max(fx.zoomPunch, amount));
}

export function triggerChromatic(fx, amount = 0.85) {
  fx.chromatic = Math.min(1.0, Math.max(fx.chromatic, amount));
}

export function triggerSquash(fx, wallAngle, amount = 1.0) {
  fx.squashAngle = wallAngle;
  fx.squashAmt = Math.min(1.0, Math.max(fx.squashAmt, amount));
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

export function updateFx(fx, dt, isGameover, state = null, realDt = dt) {
  if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - dt * 44);
  if (fx.screenFlash > 0) fx.screenFlash = Math.max(0, fx.screenFlash - dt * 3.6);
  if (fx.speedlines > 0) fx.speedlines = Math.max(0, fx.speedlines - dt * (isGameover ? 1.1 : 2.5));
  if (fx.chromatic > 0) fx.chromatic = Math.max(0, fx.chromatic - dt * 4.2);
  if (fx.zoomPunch > 0) fx.zoomPunch = Math.max(0, fx.zoomPunch * Math.pow(0.0015, dt) - dt * 0.04);
  if (fx.squashAmt > 0) fx.squashAmt = Math.max(0, fx.squashAmt - dt * 5.8);

  // 方向性镜头冲量指数弹性回正
  const kickDecay = Math.pow(0.0002, dt);
  fx.kickX *= kickDecay;
  fx.kickY *= kickDecay;
  if (Math.abs(fx.kickX) < 0.15) fx.kickX = 0;
  if (Math.abs(fx.kickY) < 0.15) fx.kickY = 0;

  // 黑白一闪冲击帧始终按真实时间走完 2~4 帧（先闪→再彩色定格→再爆裂）
  if (fx.impactFrame) {
    fx.impactFrame.age += realDt;
    if (fx.impactFrame.age >= fx.impactFrame.dur) {
      fx.impactFrame = null;
    }
  }

  fx.tauntPopAge += dt;
  if (isGameover) fx.deathAge += dt;

  // 持续状态驱动的粒子生成（高速幻影切片、定锚聚能吸光、高热度背景火星）
  if (state && !isGameover) {
    const p = state.player;
    if (p.mode === 'dash') {
      fx.afterimageAccum += dt;
      while (fx.afterimageAccum >= 0.016) {
        fx.afterimageAccum -= 0.016;
        fx.afterimages.push({
          x: p.x,
          y: p.y,
          angle: Math.atan2(p.dashUy, p.dashUx),
          overdrive: p.overdriveActive,
          age: 0,
          dur: 0.18,
        });
      }
    } else {
      fx.afterimageAccum = 0;
    }

    if (p.mode === 'aim') {
      fx.aimSparkAccum += dt;
      while (fx.aimSparkAccum >= 0.026) {
        fx.aimSparkAccum -= 0.026;
        const a = Math.random() * Math.PI * 2;
        const dist = 34 + Math.random() * 34;
        fx.aimSparks.push({
          angle: a,
          dist,
          maxDist: dist,
          color: state.overdriveReady ? '#ffd95a' : '#7af6ff',
          age: 0,
          dur: 0.22,
        });
      }
    } else {
      fx.aimSparkAccum = 0;
    }

    const theme = HEAT_THEMES[getHeatTier(state.collectedCount)];
    if (theme.emberRate > 0) {
      fx.emberAccum += dt * theme.emberRate;
      while (fx.emberAccum >= 1) {
        fx.emberAccum -= 1;
        if (fx.embers.length < 48) {
          fx.embers.push({
            x: Math.random() * DESIGN_W,
            y: DESIGN_H + 10,
            vx: (Math.random() - 0.5) * 42,
            vy: -(90 + Math.random() * 140),
            size: 2.2 + Math.random() * 3.8,
            color: theme.emberColor,
            life: 2.5 + Math.random() * 2.5,
            maxLife: 5.0,
          });
        }
      }
    }
  }

  for (let i = fx.slashTears.length - 1; i >= 0; i--) {
    const st = fx.slashTears[i];
    st.age += dt;
    if (st.age >= st.dur) fx.slashTears.splice(i, 1);
  }

  for (let i = fx.dimensionSlashes.length - 1; i >= 0; i--) {
    const ds = fx.dimensionSlashes[i];
    if (ds.delay > 0) {
      ds.delay -= realDt;
      continue;
    }
    ds.age += realDt;
    if (ds.age >= ds.dur) fx.dimensionSlashes.splice(i, 1);
  }

  for (let i = fx.slicedGhosts.length - 1; i >= 0; i--) {
    const sg = fx.slicedGhosts[i];
    sg.age += dt;
    sg.x += sg.vx * dt;
    sg.y += sg.vy * dt;
    sg.vx *= Math.pow(0.18, dt);
    sg.vy *= Math.pow(0.18, dt);
    sg.angle += sg.vRot * dt;
    if (sg.age >= sg.dur) fx.slicedGhosts.splice(i, 1);
  }

  for (let i = fx.grazeArcs.length - 1; i >= 0; i--) {
    const ga = fx.grazeArcs[i];
    ga.age += dt;
    if (ga.age >= ga.dur) fx.grazeArcs.splice(i, 1);
  }

  for (let i = fx.afterimages.length - 1; i >= 0; i--) {
    const af = fx.afterimages[i];
    af.age += dt;
    if (af.age >= af.dur) fx.afterimages.splice(i, 1);
  }

  for (let i = fx.aimSparks.length - 1; i >= 0; i--) {
    const sp = fx.aimSparks[i];
    sp.age += dt;
    if (sp.age >= sp.dur) fx.aimSparks.splice(i, 1);
  }

  for (let i = fx.embers.length - 1; i >= 0; i--) {
    const e = fx.embers[i];
    e.x += e.vx * dt + Math.sin(e.life * 3.5) * 18 * dt;
    e.y += e.vy * dt;
    e.life -= dt;
    if (e.life <= 0 || e.y < -20) fx.embers.splice(i, 1);
  }

  for (let i = fx.mangaSlams.length - 1; i >= 0; i--) {
    const m = fx.mangaSlams[i];
    m.age += dt;
    if (m.age >= m.dur) fx.mangaSlams.splice(i, 1);
  }

  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.pow(0.06, dt);
    p.vy *= Math.pow(0.06, dt);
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
    f.y -= 58 * dt;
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
  const count = 44;
  const outerR = Math.hypot(DESIGN_W, DESIGN_H) * 0.74;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.globalAlpha = Math.min(0.92, intensity * 0.62);
  for (let i = 0; i < count; i++) {
    const baseA = (Math.PI * 2 * i) / count + ((i % 3) - 1) * 0.018;
    const jitter = Math.sin(i * 19.3 + seedPhase * 22) * 0.5 + 0.5;
    const innerR = arenaR + 18 + jitter * 115;
    const spread = 0.008 + jitter * 0.02;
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

    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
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

// 锯齿高压电弧绘制（擦弹瞬间连结玩家与影子）
function drawLightningBolt(ctx, x1, y1, x2, y2, seed, color, width, jitterAmp) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const segs = 7;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    const wave = Math.sin(seed * 13.7 + i * 7.1) * jitterAmp;
    ctx.lineTo(x1 + dx * t + nx * wave, y1 + dy * t + ny * wave);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

// 重口味日漫黑白一闪冲击帧（全屏高对比反色 + 巨型白斩线 + 断口星爆）
function renderImpactFrameOverlay(ctx, imp, cx, cy, arenaScale, arenaR) {
  const k = imp.age / imp.dur;
  const firstHalf = k < 0.52;

  ctx.save();
  // 前半程纯黑底纯白斩，后半程纯白闪纸黑斩（经典 2 帧黑白反色闪！）
  ctx.fillStyle = firstHalf ? '#030306' : '#f7f8fc';
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);

  const ink = firstHalf ? '#ffffff' : '#05060c';
  drawMangaSpeedlines(ctx, cx, cy, arenaR * 0.65, 1.4, ink, imp.age * 90);

  ctx.translate(cx, cy);
  ctx.scale(arenaScale, arenaScale);

  // 粗黑/纯白竞技场骨架
  ctx.strokeStyle = ink;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS, 0, Math.PI * 2);
  ctx.stroke();

  // 贯穿切弦的巨幅居合刀痕
  if (imp.hasSlash) {
    const dx = imp.bx - imp.ax;
    const dy = imp.by - imp.ay;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const ext = 240;
    ctx.strokeStyle = ink;
    ctx.lineWidth = firstHalf ? 26 : 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(imp.ax - ux * ext, imp.ay - uy * ext);
    ctx.lineTo(imp.bx + ux * ext, imp.by + uy * ext);
    ctx.stroke();

    ctx.strokeStyle = imp.accent;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(imp.ax - ux * ext, imp.ay - uy * ext);
    ctx.lineTo(imp.bx + ux * ext, imp.by + uy * ext);
    ctx.stroke();
  }

  // 全屏清场次元斩模式：黑白反色帧内追加 5 道撕裂全场的巨幅交叉白斩线！
  if (imp.multiSlash) {
    const angles = [-0.62, 0.48, -1.25, 1.12, 0.05];
    const ext = ARENA_RADIUS * 1.9;
    for (let i = 0; i < angles.length; i++) {
      const a = angles[i];
      const off = (i - 2) * 58;
      const mx = imp.fx * 0.4 + -Math.sin(a) * off;
      const my = imp.fy * 0.4 + Math.cos(a) * off;
      ctx.strokeStyle = i % 2 === 0 ? ink : imp.accent;
      ctx.lineWidth = i % 2 === 0 ? 18 : 10;
      ctx.beginPath();
      ctx.moveTo(mx - Math.cos(a) * ext, my - Math.sin(a) * ext);
      ctx.lineTo(mx + Math.cos(a) * ext, my + Math.sin(a) * ext);
      ctx.stroke();
    }
  }

  // 击中焦点十字星芒爆发（一抹鲜红或炽金，黑白中唯一跳色）
  ctx.save();
  ctx.translate(imp.fx, imp.fy);
  ctx.fillStyle = imp.accent;
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((Math.PI * 0.25) * i + (firstHalf ? 0 : 0.2));
    const rayLen = i % 2 === 0 ? 155 : 95;
    const rayW = i % 2 === 0 ? 14 : 8;
    ctx.beginPath();
    ctx.moveTo(-rayLen, 0);
    ctx.lineTo(0, -rayW);
    ctx.lineTo(rayLen, 0);
    ctx.lineTo(0, rayW);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

export function renderGame(ctx, state, fx, layout, opts = {}) {
  const bestRounds = opts.bestRounds || 0;
  const archive = opts.archive || null;
  const focusAmt = Math.max(state.focusBulletTime || 0, opts.bulletTime ? 1 : 0);
  const bulletTime = focusAmt > 0.18;
  const cx = layout.arenaCx;
  const cy = layout.arenaCy;
  const isDead = state.phase === 'gameover';
  const isOverdrive = state.overdriveReady || state.player.overdriveActive;
  const heatTier = getHeatTier(state.collectedCount);
  const theme = HEAT_THEMES[heatTier];

  // 128 BPM 节拍脉冲（凝神子弹时间期间节奏微放缓）
  const beatPhase = (state.elapsed % BPM_PERIOD) / BPM_PERIOD;
  const beatPulse = isDead ? 0 : Math.pow(1 - beatPhase, 3.2) * (1 - focusAmt * 0.55);

  // 镜头 Zoom Punch + 死亡镜头推进特写
  const deathZoom = isDead ? Math.min(0.09, fx.deathAge * 0.36) : 0;
  const zoomFactor = 1 + fx.zoomPunch + deathZoom;
  const arenaScale = layout.arenaScale * zoomFactor;

  // 若正处于黑白漫画一闪反色帧，直接整屏切高对比冲击画面！
  if (fx.impactFrame) {
    renderImpactFrameOverlay(ctx, fx.impactFrame, cx, cy, arenaScale, layout.arenaR);
    return;
  }

  // 1. 回合变天动态背景（铺满全屏 720×1560）
  const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, DESIGN_H * 0.78);
  bg.addColorStop(0, bulletTime ? '#0f2842' : isOverdrive ? '#2d1f0a' : theme.bgInner);
  bg.addColorStop(0.55, theme.bgMid);
  bg.addColorStop(1, theme.bgOuter);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);

  // 1.2 高热度背景飘浮火星（第 3 回合起出现，10+ 回合日蚀满屏金红烬火）
  if (fx.embers.length > 0) {
    ctx.save();
    for (const e of fx.embers) {
      const alpha = Math.min(0.85, (e.life / e.maxLife) * 1.3);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y - e.size * 1.6);
      ctx.lineTo(e.x + e.size * 0.7, e.y);
      ctx.lineTo(e.x, e.y + e.size * 1.6);
      ctx.lineTo(e.x - e.size * 0.7, e.y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 1.5 日漫外围放射集中速度线
  const baseDeathLines = isDead ? 0.3 : isOverdrive ? 0.14 + beatPulse * 0.12 : 0;
  drawMangaSpeedlines(
    ctx,
    cx,
    cy,
    layout.arenaR * zoomFactor,
    Math.max(fx.speedlines, baseDeathLines),
    fx.speedlines > baseDeathLines ? fx.speedlineColor : isOverdrive ? '#ffd23f' : '#ff235d',
    state.elapsed
  );

  // 镜头合成偏移 = 方向性回弹冲量 + 微随机高频震动 + 死亡聚焦偏移
  const randSx = fx.shake > 0 ? (Math.random() - 0.5) * fx.shake * 1.6 : 0;
  const randSy = fx.shake > 0 ? (Math.random() - 0.5) * fx.shake * 1.6 : 0;
  let focusOx = 0;
  let focusOy = 0;
  if (isDead && state.deathInfo) {
    const focusK = Math.min(1, fx.deathAge * 4.5);
    focusOx = -state.deathInfo.x * arenaScale * 0.16 * focusK;
    focusOy = -state.deathInfo.y * arenaScale * 0.16 * focusK;
  }

  ctx.save();
  ctx.translate(cx + fx.kickX + randSx + focusOx, cy + fx.kickY + randSy + focusOy);
  ctx.scale(arenaScale, arenaScale);

  // 2. 竞技场圆盘底色 + 128 BPM 节拍呼吸同心刻度
  const arenaGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, ARENA_RADIUS);
  arenaGrad.addColorStop(0, isDead ? '#201024' : bulletTime ? '#0d263e' : theme.arenaInner);
  arenaGrad.addColorStop(0.84, '#090c1a');
  arenaGrad.addColorStop(1, '#060812');
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = arenaGrad;
  ctx.fill();

  // 128 BPM 旋转刻度盘 & 节拍膨胀环
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS - 2, 0, Math.PI * 2);
  ctx.clip();

  const gridAlpha = bulletTime ? 0.2 : 0.08 + beatPulse * 0.12;
  ctx.strokeStyle = bulletTime ? `rgba(100, 232, 255, ${gridAlpha})` : `rgba(${theme.gridRgb}, ${gridAlpha})`;
  ctx.lineWidth = 1.5 + beatPulse * 1.2;
  for (const frac of [0.35, 0.68]) {
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_RADIUS * (frac + beatPulse * 0.014), 0, Math.PI * 2);
    ctx.stroke();
  }

  // 随热度加速慢旋的准星十字 + 外缘 12 刻度
  ctx.save();
  ctx.rotate(state.elapsed * theme.rotSpeed);
  ctx.strokeStyle = `rgba(${theme.gridRgb}, ${0.07 + beatPulse * 0.07})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-ARENA_RADIUS, 0);
  ctx.lineTo(ARENA_RADIUS, 0);
  ctx.moveTo(0, -ARENA_RADIUS);
  ctx.lineTo(0, ARENA_RADIUS);
  ctx.stroke();

  for (let i = 0; i < 12; i++) {
    const a = (Math.PI * 2 * i) / 12;
    const inner = ARENA_RADIUS - (i % 3 === 0 ? 18 : 10);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    ctx.lineTo(Math.cos(a) * (ARENA_RADIUS - 2), Math.sin(a) * (ARENA_RADIUS - 2));
    ctx.stroke();
  }
  ctx.restore();

  // 3. 历史切弦星图
  const killerId = state.deathInfo ? state.deathInfo.killerId : -1;
  for (let i = 0; i < state.chordsHistory.length; i++) {
    const ch = state.chordsHistory[i];
    if (ch.slain && !isDead) continue;
    const isKiller = isDead && ch.id === killerId;
    ctx.beginPath();
    ctx.moveTo(ch.ax, ch.ay);
    ctx.lineTo(ch.bx, ch.by);
    if (isKiller) {
      ctx.strokeStyle = 'rgba(255, 58, 108, 0.95)';
      ctx.lineWidth = 5;
      ctx.shadowColor = '#ff2a68';
      ctx.shadowBlur = 20;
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
  ctx.restore(); // 结束场地内裁剪

  // 3.5 居合刀光撕裂弦（高曝纯白切穿 → 沿法线向内收缩）
  for (const st of fx.slashTears) {
    const k = st.age / st.dur;
    const fade = Math.max(0, 1 - k);
    const wOuter = st.width * (1 - k * 0.85) * (k < 0.18 ? 1.45 : 1);
    ctx.save();
    ctx.lineCap = 'round';
    // 色散双刃外晕
    if (fx.chromatic > 0.1 || st.overdrive) {
      const off = 3 + fx.chromatic * 6;
      ctx.globalAlpha = fade * 0.55;
      ctx.strokeStyle = '#ff1f5a';
      ctx.lineWidth = wOuter * 0.7;
      ctx.beginPath();
      ctx.moveTo(st.ax - off, st.ay);
      ctx.lineTo(st.bx - off, st.by);
      ctx.stroke();

      ctx.strokeStyle = '#38f0ff';
      ctx.beginPath();
      ctx.moveTo(st.ax + off, st.ay);
      ctx.lineTo(st.bx + off, st.by);
      ctx.stroke();
    }

    ctx.globalAlpha = fade;
    ctx.shadowColor = st.color;
    ctx.shadowBlur = st.overdrive ? 32 : 20;
    ctx.strokeStyle = st.color;
    ctx.lineWidth = wOuter;
    ctx.beginPath();
    ctx.moveTo(st.ax, st.ay);
    ctx.lineTo(st.bx, st.by);
    ctx.stroke();

    // 纯白刀芯高曝闪光
    ctx.shadowBlur = 0;
    ctx.strokeStyle = st.coreColor;
    ctx.lineWidth = Math.max(2, wOuter * 0.48);
    ctx.beginPath();
    ctx.moveTo(st.ax, st.ay);
    ctx.lineTo(st.bx, st.by);
    ctx.stroke();
    ctx.restore();
  }

  // 3.6 全屏次元乱斩交叉剑网（冲破圆盘边界的金白巨斩！）
  for (const ds of fx.dimensionSlashes) {
    if (ds.delay > 0) continue;
    const k = ds.age / ds.dur;
    const fade = Math.max(0, 1 - k);
    const w = ds.width * (k < 0.16 ? 1.55 : 1 - k * 0.88);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.lineCap = 'round';
    ctx.shadowColor = ds.color;
    ctx.shadowBlur = 28;
    ctx.strokeStyle = ds.color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(ds.ax, ds.ay);
    ctx.lineTo(ds.bx, ds.by);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, w * 0.52);
    ctx.beginPath();
    ctx.moveTo(ds.ax, ds.ay);
    ctx.lineTo(ds.bx, ds.by);
    ctx.stroke();
    ctx.restore();
  }

  // 4. 拔刀两拍：定锚向心吸光 + 实时激光扫射 + 穿心星芒准星锁死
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

    // 定锚向心聚能光丝（Anticipation 蓄力感）
    ctx.save();
    for (const sp of fx.aimSparks) {
      const k = sp.age / sp.dur;
      const curD = sp.maxDist * (1 - k * k);
      const tailD = Math.min(sp.maxDist, curD + 16);
      ctx.strokeStyle = sp.color;
      ctx.globalAlpha = Math.sin(k * Math.PI) * 0.85;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(sp.angle) * tailD, p.y + Math.sin(sp.angle) * tailD);
      ctx.lineTo(p.x + Math.cos(sp.angle) * curD, p.y + Math.sin(sp.angle) * curD);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(chord.endX, chord.endY);
    if (state.overdriveReady) {
      ctx.strokeStyle = '#ffe97a';
      ctx.lineWidth = targetBullseye ? 9 : 6.5;
      ctx.shadowColor = '#ff9d00';
      ctx.shadowBlur = 26;
    } else if (targetBullseye) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7.5;
      ctx.shadowColor = '#ffd23f';
      ctx.shadowBlur = 28;
    } else if (targetLocked) {
      ctx.strokeStyle = '#ffd95a';
      ctx.lineWidth = 4.4;
      ctx.shadowColor = '#ffbe2e';
      ctx.shadowBlur = 16;
    } else {
      ctx.strokeStyle = bulletTime ? '#8ef8ff' : 'rgba(116, 240, 255, 0.85)';
      ctx.lineWidth = bulletTime ? 3.4 : 2.6;
      ctx.shadowColor = '#4de8ff';
      ctx.shadowBlur = 10;
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(chord.endX, chord.endY, targetBullseye ? 11 : targetLocked || state.overdriveReady ? 9 : 6, 0, Math.PI * 2);
    ctx.fillStyle = targetBullseye ? '#ffffff' : state.overdriveReady || targetLocked ? '#ffd95a' : '#74f0ff';
    ctx.fill();

    // 无敌暴走就绪时：在激光落点画出半透明 220px 金环清屏预览圈，一眼看懂落地炸碎哪一片红影！
    if (state.overdriveReady) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, ARENA_RADIUS - 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.setLineDash([10, 10]);
      ctx.strokeStyle = 'rgba(255, 217, 90, 0.58)';
      ctx.fillStyle = 'rgba(255, 198, 56, 0.08)';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(chord.endX, chord.endY, OVERDRIVE_SHOCKWAVE_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 聚能锁扣环
    const lockR = PLAYER_RADIUS + 9 + Math.sin(p.aimAge * 22) * 2.5;
    ctx.strokeStyle = targetBullseye ? '#ffffff' : state.overdriveReady ? '#ffd23f' : targetLocked ? '#ffd95a' : '#74f0ff';
    ctx.lineWidth = targetBullseye ? 4 : 3;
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

  // 6. 金色能量核 + 穿心十字星芒准星锁死
  if (!isDead) {
    const tgt = state.target;
    const pulse = 1 + Math.sin(tgt.pulse) * 0.12 + beatPulse * 0.1;
    const spin = state.elapsed * 2.3;

    const wave = (state.elapsed * 1.45) % 1;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 214, 72, ${(1 - wave) * 0.58})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(tgt.x, tgt.y, TARGET_RADIUS + wave * 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(tgt.x, tgt.y);
    ctx.rotate(spin);
    ctx.scale(pulse, pulse);
    ctx.shadowColor = '#ffbe2e';
    ctx.shadowBlur = targetBullseye ? 32 : 22;
    ctx.fillStyle = targetBullseye ? '#fff7bd' : '#ffd95a';
    ctx.beginPath();
    ctx.moveTo(0, -TARGET_RADIUS);
    ctx.lineTo(TARGET_RADIUS * 0.88, 0);
    ctx.lineTo(0, TARGET_RADIUS);
    ctx.lineTo(-TARGET_RADIUS * 0.88, 0);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -TARGET_RADIUS * 0.45);
    ctx.lineTo(TARGET_RADIUS * 0.4, 0);
    ctx.lineTo(0, TARGET_RADIUS * 0.45);
    ctx.lineTo(-TARGET_RADIUS * 0.4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 穿心死线锁死：高速旋转四角准星 + 白色星芒闪十字！
    if (targetLocked) {
      ctx.save();
      ctx.translate(tgt.x, tgt.y);
      ctx.rotate(-state.elapsed * (targetBullseye ? 6.5 : 3.2));
      const lockBoxR = TARGET_RADIUS + (targetBullseye ? 14 : 11);
      ctx.strokeStyle = targetBullseye ? '#ffffff' : '#ffd95a';
      ctx.lineWidth = targetBullseye ? 3.5 : 2.2;
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI * 0.5);
        ctx.beginPath();
        ctx.moveTo(lockBoxR - 7, -lockBoxR);
        ctx.lineTo(lockBoxR, -lockBoxR);
        ctx.lineTo(lockBoxR, -lockBoxR + 7);
        ctx.stroke();
      }
      if (targetBullseye) {
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = '#ffd23f';
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(-36, 0);
        ctx.lineTo(0, -3.5);
        ctx.lineTo(36, 0);
        ctx.lineTo(0, 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, -36);
        ctx.lineTo(3.5, 0);
        ctx.lineTo(0, 36);
        ctx.lineTo(-3.5, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // 7. 猩红影子 + 拦腰斩断飞散的半壳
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
          ? `rgba(255, 48, 102, ${frac * (g.dashing ? 0.82 : 0.36)})`
          : `rgba(255, 110, 148, ${frac * 0.25})`;
        ctx.lineWidth = (g.dashing ? GHOST_RADIUS * 1.55 : GHOST_RADIUS * 0.9) * frac;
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
      ctx.shadowBlur = isKiller ? 30 : g.dashing ? 22 : 12;
    }
    ctx.fillStyle = isKiller ? '#ff1755' : g.dashing ? '#ff336a' : '#d9285a';
    ctx.beginPath();
    ctx.arc(g.x, g.y, isKiller ? GHOST_RADIUS + 3 : GHOST_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = isKiller ? '#ffffff' : '#ffd0dc';
    ctx.beginPath();
    ctx.arc(g.x, g.y, GHOST_RADIUS * 0.4, 0, Math.PI * 2);
    ctx.fill();

    // 无敌暴走就绪/进行时：把全场红影直接标成“金色十字斩杀猎物”，玩家一眼秒懂别躲直接砍！
    if (isOverdrive && !isDead) {
      ctx.save();
      ctx.translate(g.x, g.y);
      const pulseR = GHOST_RADIUS + 9 + Math.sin(state.elapsed * 16) * 2.5;
      ctx.strokeStyle = '#ffe97a';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
      ctx.stroke();

      // 金色 ✕ 猎物十字标
      const cross = GHOST_RADIUS + 3;
      ctx.strokeStyle = '#fff9d6';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-cross * 0.65, -cross * 0.65);
      ctx.lineTo(cross * 0.65, cross * 0.65);
      ctx.moveTo(cross * 0.65, -cross * 0.65);
      ctx.lineTo(-cross * 0.65, cross * 0.65);
      ctx.stroke();
      ctx.restore();
    }

    // 凝神子弹时间下：给活跃影子罩上一层冷青色时间缓速环，直观呈现“它变慢了！”
    if (g.armed && focusAmt > 0.22 && !isDead && !isOverdrive) {
      ctx.strokeStyle = `rgba(98, 240, 255, ${focusAmt * 0.72})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(g.x, g.y, GHOST_RADIUS + 6, 0, Math.PI * 2);
      ctx.stroke();
    }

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

  // 被暴走拦腰斩断飞散的影子半壳
  for (const sg of fx.slicedGhosts) {
    const k = sg.age / sg.dur;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - k * k);
    ctx.translate(sg.x, sg.y);
    ctx.rotate(sg.angle);
    ctx.fillStyle = sg.color;
    ctx.shadowColor = '#ffd95a';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    if (sg.side < 0) {
      ctx.arc(0, 0, sg.r, Math.PI, Math.PI * 2);
    } else {
      ctx.arc(0, 0, sg.r, 0, Math.PI);
    }
    ctx.closePath();
    ctx.fill();

    // 炽白灼热切口边缘
    ctx.strokeStyle = '#fff9d6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-sg.r, 0);
    ctx.lineTo(sg.r, 0);
    ctx.stroke();
    ctx.restore();
  }

  // 7.5 擦弹高压锯齿闪电弧
  for (const ga of fx.grazeArcs) {
    const k = ga.age / ga.dur;
    const alpha = Math.max(0, 1 - k);
    const flicker = Math.floor(ga.age * 60) * 1.7 + ga.seed;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = '#3deeff';
    ctx.shadowBlur = 18;
    drawLightningBolt(ctx, ga.x1, ga.y1, ga.x2, ga.y2, flicker, '#3deeff', 6 * (1 - k * 0.5), 16);
    drawLightningBolt(ctx, ga.x1, ga.y1, ga.x2, ga.y2, flicker + 3.1, '#ffffff', 2.6, 12);
    ctx.restore();
  }

  // 8. 玩家白球 / 炽金暴走光梭 + 幻影切片 + 撞壁压扁回弹
  if (fx.afterimages.length > 0) {
    ctx.save();
    for (const af of fx.afterimages) {
      const k = af.age / af.dur;
      ctx.save();
      ctx.globalAlpha = (1 - k) * 0.45;
      ctx.translate(af.x, af.y);
      ctx.rotate(af.angle);
      ctx.scale(2.15 * (1 - k * 0.25), 0.62);
      ctx.fillStyle = af.overdrive ? '#ffd23f' : '#58eeff';
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  if (p.trail.length > 1) {
    ctx.save();
    for (let i = 1; i < p.trail.length; i++) {
      const a = p.trail[i - 1];
      const b = p.trail[i];
      const frac = i / p.trail.length;
      const goldTrail = b.overdrive || isOverdrive;
      ctx.strokeStyle = goldTrail
        ? `rgba(255, 214, 72, ${frac * 0.96})`
        : p.mode === 'dash'
          ? `rgba(128, 245, 255, ${frac * 0.88})`
          : `rgba(215, 242, 255, ${frac * 0.42})`;
      ctx.lineWidth = (goldTrail ? PLAYER_RADIUS * 2.2 : p.mode === 'dash' ? PLAYER_RADIUS * 1.65 : PLAYER_RADIUS * 1.0) * frac;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(p.x, p.y);
  if (p.mode === 'dash') {
    // 高速光梭拉长（2.35x 长、0.58x 扁）
    ctx.rotate(Math.atan2(p.dashUy, p.dashUx));
    ctx.scale(2.35, 0.58);
  } else if (fx.squashAmt > 0.01) {
    // 撞壁沿法线压扁回弹
    ctx.rotate(fx.squashAngle);
    ctx.scale(1 - fx.squashAmt * 0.42, 1 + fx.squashAmt * 0.48);
  }
  ctx.shadowColor = isDead ? '#ff3a6c' : isOverdrive ? '#ffae00' : '#6cf3ff';
  ctx.shadowBlur = isOverdrive ? 32 : p.mode === 'dash' ? 28 : 16;
  ctx.fillStyle = isOverdrive ? '#fff4a8' : '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, isOverdrive ? PLAYER_RADIUS + 2.5 : PLAYER_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 9. 竞技场外框 + 高潮 RGB 色散裂影 + 3 格斩影充能外弧 + 撞壁弧光
  if (fx.chromatic > 0.04) {
    const shift = fx.chromatic * 9;
    ctx.save();
    ctx.globalAlpha = fx.chromatic * 0.72;
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#ff1e5a';
    ctx.beginPath();
    ctx.arc(-shift, 0, ARENA_RADIUS, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#2cf0ff';
    ctx.beginPath();
    ctx.arc(shift, 0, ARENA_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.strokeStyle = isDead
    ? 'rgba(255, 66, 114, 0.78)'
    : isOverdrive
      ? 'rgba(255, 214, 72, 0.96)'
      : `rgba(${theme.ringRgb}, ${0.46 + beatPulse * 0.36})`;
  ctx.lineWidth = (isOverdrive ? 5.5 : 4) + beatPulse * 1.8;
  ctx.shadowColor = isDead ? '#ff2a68' : isOverdrive ? '#ffae00' : theme.ringGlow;
  ctx.shadowBlur = (isOverdrive ? 24 : 14) + beatPulse * 14;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  if (!isDead) {
    // 居合凝神 · 子弹时间逆转冰蓝刻度环（自动或长按触发时浮现，极具主角技仪式感）
    if (focusAmt > 0.08) {
      ctx.save();
      ctx.rotate(-state.elapsed * 0.55);
      ctx.setLineDash([12, 16]);
      ctx.strokeStyle = `rgba(110, 242, 255, ${focusAmt * 0.68})`;
      ctx.lineWidth = 3.2;
      ctx.shadowColor = '#3deeff';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(0, 0, ARENA_RADIUS + 23, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const segRadius = ARENA_RADIUS + 11 + beatPulse * 2;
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
      ctx.lineWidth = filled ? 5.5 : 3;
      ctx.lineCap = 'round';
      if (filled) {
        ctx.shadowColor = '#ffaa00';
        ctx.shadowBlur = isOverdrive ? 18 : 10;
      }
      ctx.beginPath();
      ctx.arc(0, 0, segRadius, startA, startA + segSpan);
      ctx.stroke();
      ctx.restore();
    }
  }

  for (const wf of fx.wallFlashes) {
    const k = wf.age / wf.dur;
    const span = 0.2 + k * 0.5;
    ctx.save();
    ctx.strokeStyle = `rgba(180, 252, 255, ${(1 - k) * 0.98})`;
    ctx.lineWidth = 8.5 * (1 - k * 0.5);
    ctx.lineCap = 'round';
    ctx.shadowColor = '#6cf3ff';
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(0, 0, ARENA_RADIUS, wf.angle - span, wf.angle + span);
    ctx.stroke();
    ctx.restore();
  }

  // 10. 冲击波、尖锐刀片火花、飘字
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
    const alpha = Math.max(0, pt.life / pt.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;
    const spd = Math.hypot(pt.vx, pt.vy);
    if (pt.sharp && spd > 18) {
      // 尖锐细长三角刀片火花（沿速度方向拉尖）
      const ang = Math.atan2(pt.vy, pt.vx);
      const len = Math.max(pt.size * 2.2, Math.min(34, spd * 0.075));
      const wid = pt.size * 0.52 * (0.4 + alpha * 0.6);
      ctx.translate(pt.x, pt.y);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(len, 0);
      ctx.lineTo(0, -wid);
      ctx.lineTo(-len * 0.65, 0);
      ctx.lineTo(0, wid);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  if (isDead && state.deathInfo) {
    const d = state.deathInfo;
    const pulse = 1 + Math.sin(fx.deathAge * 7) * 0.15;
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(d.x, d.y, 26 * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (const f of fx.floaters) {
    const k = f.age / f.dur;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - Math.pow(k, 1.8));
    ctx.font = `italic 900 ${f.size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#05060c';
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  }

  ctx.restore(); // 结束场地坐标系

  // 详情页顶部模式胶囊
  drawDetailModeBar(ctx, layout, state, archive);

  // 11. 顶部日漫风巨型 HUD
  const maxBannerW = Math.max(260, layout.w - 36);
  if (!isDead) {
    const rounds = state.collectedCount;
    const taunt = isOverdrive ? '无敌已满！斩中红影即清全屏！' : getRoundTaunt(rounds);
    if (fx.lastTauntText !== taunt) {
      fx.lastTauntText = taunt;
      fx.tauntPopAge = 0;
    }

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    const numY = layout.hudTop + 48;
    const numScale = (fx.tauntPopAge < 0.24 ? mangaSlamScale(fx.tauntPopAge, 1.35) : 1) + beatPulse * 0.04;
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
    ctx.fillStyle = isOverdrive ? '#ffe268' : heatTier >= 3 ? '#ffd95a' : rounds > 0 ? '#ff3a6c' : '#ffffff';
    ctx.shadowColor = isOverdrive || heatTier >= 3 ? 'rgba(255,190,40,0.65)' : rounds > 0 ? 'rgba(255,46,104,0.55)' : 'rgba(110,235,255,0.35)';
    ctx.shadowBlur = 20;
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
      ? '⚡ 凝神子弹时间 · 看穿了，出刀！'
      : `得分 ${state.score}  ·  穿心 ${state.bullseyeCount}  ·  斩影 ${state.slayCount}`;
    ctx.fillText(sub, cx, layout.hudTop + 184);

    // 眼皮底下的 4 格「无敌清屏剑气槽」：一眼看懂怎么攒无敌、差几格满
    const barY = layout.hudTop + 224;
    const gemCount = OVERDRIVE_MAX_CHARGE;
    const gemGap = 28;
    const filledCount = isOverdrive ? gemCount : state.overdriveCharge;
    const labelText = isOverdrive
      ? '无敌清屏就绪 · 斩中一颗即清全屏'
      : `无敌剑气 ${filledCount}/${gemCount}（吃核+1 穿心/擦弹+2）`;

    ctx.save();
    const gemsWidth = (gemCount - 1) * gemGap + 16;
    ctx.font = `800 18px ${FONT}`;
    const textW = ctx.measureText(labelText).width;
    const totalW = gemsWidth + 14 + textW;
    const startX = cx - totalW * 0.5 + 8;

    for (let i = 0; i < gemCount; i++) {
      const gx = startX + i * gemGap;
      const lit = i < filledCount;
      const r = isOverdrive ? 9.5 + Math.sin(state.elapsed * 14 + i) * 1.4 : lit ? 9 : 7.5;
      ctx.save();
      ctx.translate(gx, barY);
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.85, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.85, 0);
      ctx.closePath();
      if (lit) {
        ctx.fillStyle = isOverdrive ? '#fff5a6' : '#ffd23f';
        ctx.shadowColor = '#ffaa00';
        ctx.shadowBlur = isOverdrive ? 16 : 8;
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(20, 28, 52, 0.9)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(130, 175, 240, 0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isOverdrive ? '#ffe878' : 'rgba(218, 232, 255, 0.86)';
    ctx.fillText(labelText, startX + gemsWidth + 6, barY);
    ctx.restore();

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
    ctx.globalAlpha = fx.screenFlash * 0.26;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
    ctx.restore();
  }

  // 凝神子弹时间边缘聚焦暗角（把视线压向圆盘中心）
  if (focusAmt > 0.12 && !isDead) {
    ctx.save();
    const vig = ctx.createRadialGradient(cx, cy, layout.arenaR * 0.85, cx, cy, DESIGN_H * 0.72);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, `rgba(4, 24, 44, ${focusAmt * 0.42})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
    ctx.restore();
  }
}
