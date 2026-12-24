// 《三回合》高辨识少年漫画母题 + 零shadowBlur双层锐利绘制 + 128 BPM 活舞台 + 抖音安全区自适应渲染器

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
  getRankBadge,
} from './copy.js';
import { drawGameOverModal } from './gameover-modal.js';
import { getSpriteBank, getFlipbookCell, getGhostSpinAngle } from './sprite-atlas.js';

export const DESIGN_W = 720;
export const DESIGN_H = 1560;
const FONT = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const BPM_PERIOD = 60 / 128;

// 4 档回合热度变天色板
const HEAT_THEMES = [
  {
    bgInner: '#13182e',
    bgMid: '#090c18',
    bgOuter: '#04050b',
    arenaInner: '#121830',
    ringRgb: '125, 224, 255',
    ringHex: '#4de8ff',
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
    ringHex: '#ff2b68',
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
    ringHex: '#b85cff',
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
    ringHex: '#ffae1a',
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

// 借鉴 magnum-saber：一次性缓存少年漫画半调网点（Halftone Pattern），每帧渲染开销近乎 0
let cachedHalftonePattern = null;
function getHalftonePattern(ctx) {
  if (cachedHalftonePattern !== null) return cachedHalftonePattern;
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = 16;
  tile.height = 16;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  tctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  tctx.beginPath();
  tctx.arc(4, 4, 2.2, 0, Math.PI * 2);
  tctx.arc(12, 12, 2.2, 0, Math.PI * 2);
  tctx.fill();
  cachedHalftonePattern = ctx.createPattern(tile, 'repeat');
  return cachedHalftonePattern;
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

  const topReserve = isDetail ? 292 : 256;
  const bottomReserve = isDetail ? 156 : 128;
  const availW = Math.max(240, w - 28);
  const availH = Math.max(240, h - topReserve - bottomReserve);
  const arenaScale = Math.min(1, availW / (ARENA_RADIUS * 2 + 24), availH / (ARENA_RADIUS * 2 + 24));
  const arenaR = ARENA_RADIUS * arenaScale;
  const arenaCy = box.top + topReserve + availH * 0.5;

  const pillW = Math.min(220, w * 0.42);
  const pillH = 62;
  const modePillY = box.top + 8;
  const endlessBtn = isDetail ? { x: cx - pillW - 10, y: modePillY, w: pillW, h: pillH } : null;
  const dailyBtn = isDetail ? { x: cx + 10, y: modePillY, w: pillW, h: pillH } : null;
  const hudTop = isDetail ? modePillY + pillH + 14 : box.top + 6;

  // 顶部 3 颗大金珠槽的精确设计坐标（供飞行充能流光珠精准砸入！）
  const gemBarY = hudTop + 218;
  const gemGap = 38;
  const gemPositions = [0, 1, 2].map((i) => ({
    x: cx - 108 + i * gemGap,
    y: gemBarY,
  }));

  return {
    box,
    isDetail,
    w,
    h,
    arenaCx: cx,
    arenaCy,
    arenaScale,
    arenaR,
    hudTop,
    gemBarY,
    gemPositions,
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
    kanjiStamps: [], // 巨型日漫拟声词印章（斩!! / 閃!! / 危!! / 破!!）
    chargeOrbs: [], // 从爆点飞向顶部大金珠的流光能量珠（视觉因果代替文字！）
    slashTears: [],
    dimensionSlashes: [],
    slicedGhosts: [],
    flipbooks: [], // TsubuNova 16 帧透明 PNG 序列帧爆发
    grazeArcs: [],
    afterimages: [],
    embers: [],
    impactFrame: null,
    halftoneFlash: 0, // 少年漫画半调网点闪现强度
    halftoneColor: '#ff235d',
    nearMissSlowmo: 0, // 擦弹 0.18s 剧场近失慢动作倒计时
    chromatic: 0,
    zoomPunch: 0,
    kickX: 0,
    kickY: 0,
    squashAmt: 0,
    squashAngle: 0,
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
    afterimageAccum: 0,
  };
}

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

// 巨型日漫拟声词印章（斩!! / 閃!! / 危!! / 破!!）
export function spawnKanjiStamp(fx, text, x, y, color = '#ffe56b', accent = '#ff1f5a', size = 128) {
  if (fx.kanjiStamps.length >= 2) fx.kanjiStamps.shift();
  fx.kanjiStamps.push({
    text,
    x,
    y,
    color,
    accent,
    size,
    angle: (Math.random() > 0.5 ? 1 : -1) * (0.1 + Math.random() * 0.08),
    age: 0,
    dur: 0.52,
  });
}

// 因果飞行流光珠：从击破金玉/擦弹点划出弧线，精准飞入顶部大金珠槽砸亮！
export function spawnChargeOrb(fx, startDesignX, startDesignY, endDesignX, endDesignY) {
  const ctrlX = (startDesignX + endDesignX) * 0.5 + (startDesignX < DESIGN_W * 0.5 ? -90 : 90);
  const ctrlY = Math.min(startDesignY, endDesignY) - 60;
  fx.chargeOrbs.push({
    sx: startDesignX,
    sy: startDesignY,
    cx: ctrlX,
    cy: ctrlY,
    ex: endDesignX,
    ey: endDesignY,
    age: 0,
    dur: 0.38,
  });
}

export function triggerHalftone(fx, strength = 0.85, color = '#ff235d') {
  fx.halftoneFlash = Math.max(fx.halftoneFlash, strength);
  fx.halftoneColor = color;
}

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

export function spawnDimensionSlashes(fx, originX, originY, targets = []) {
  const reach = ARENA_RADIUS * 1.48;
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
  };
}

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
      r: GHOST_RADIUS + 3,
      color,
      age: 0,
      dur: 0.56,
    });
  }
}

export function spawnFlipbook(fx, kind, x, y, opts = {}) {
  if (!fx.flipbooks) fx.flipbooks = [];
  if (fx.flipbooks.length >= 28) fx.flipbooks.shift();
  fx.flipbooks.push({
    kind,
    x,
    y,
    size: opts.size || 170,
    angle: opts.angle ?? Math.random() * Math.PI * 2,
    age: 0,
    dur: opts.dur || 0.44,
    alpha: opts.alpha ?? 1,
    tint: opts.tint || '#ffffff',
    additive: opts.additive !== false,
  });
}

export function spawnGrazeArc(fx, x1, y1, x2, y2) {
  fx.grazeArcs.push({
    x1,
    y1,
    x2,
    y2,
    age: 0,
    dur: 0.28,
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
  if (fx.halftoneFlash > 0) fx.halftoneFlash = Math.max(0, fx.halftoneFlash - realDt * 2.2);
  if (fx.nearMissSlowmo > 0) fx.nearMissSlowmo = Math.max(0, fx.nearMissSlowmo - realDt);
  if (fx.speedlines > 0) fx.speedlines = Math.max(0, fx.speedlines - dt * (isGameover ? 1.1 : 2.5));
  if (fx.chromatic > 0) fx.chromatic = Math.max(0, fx.chromatic - dt * 4.2);
  if (fx.zoomPunch > 0) fx.zoomPunch = Math.max(0, fx.zoomPunch * Math.pow(0.0015, dt) - dt * 0.04);
  if (fx.squashAmt > 0) fx.squashAmt = Math.max(0, fx.squashAmt - dt * 5.8);

  const kickDecay = Math.pow(0.0002, dt);
  fx.kickX *= kickDecay;
  fx.kickY *= kickDecay;
  if (Math.abs(fx.kickX) < 0.15) fx.kickX = 0;
  if (Math.abs(fx.kickY) < 0.15) fx.kickY = 0;

  if (fx.impactFrame) {
    fx.impactFrame.age += realDt;
    if (fx.impactFrame.age >= fx.impactFrame.dur) {
      fx.impactFrame = null;
    }
  }

  fx.tauntPopAge += realDt;
  if (isGameover) fx.deathAge += realDt;

  if (state && !isGameover) {
    const p = state.player;
    if (p.mode === 'dash') {
      fx.afterimageAccum += dt;
      while (fx.afterimageAccum >= 0.015) {
        fx.afterimageAccum -= 0.015;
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

    const theme = HEAT_THEMES[getHeatTier(state.collectedCount)];
    if (theme.emberRate > 0) {
      fx.emberAccum += dt * theme.emberRate;
      while (fx.emberAccum >= 1) {
        fx.emberAccum -= 1;
        if (fx.embers.length < 44) {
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

  for (let i = fx.chargeOrbs.length - 1; i >= 0; i--) {
    const orb = fx.chargeOrbs[i];
    orb.age += realDt;
    if (orb.age >= orb.dur) fx.chargeOrbs.splice(i, 1);
  }

  for (let i = fx.kanjiStamps.length - 1; i >= 0; i--) {
    const ks = fx.kanjiStamps[i];
    ks.age += realDt;
    if (ks.age >= ks.dur) fx.kanjiStamps.splice(i, 1);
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

  if (fx.flipbooks) {
    for (let i = fx.flipbooks.length - 1; i >= 0; i--) {
      const fb = fx.flipbooks[i];
      fb.age += realDt;
      if (fb.age >= fb.dur) fx.flipbooks.splice(i, 1);
    }
  }

  for (let i = fx.grazeArcs.length - 1; i >= 0; i--) {
    const ga = fx.grazeArcs[i];
    ga.age += realDt;
    if (ga.age >= ga.dur) fx.grazeArcs.splice(i, 1);
  }

  for (let i = fx.afterimages.length - 1; i >= 0; i--) {
    const af = fx.afterimages[i];
    af.age += dt;
    if (af.age >= af.dur) fx.afterimages.splice(i, 1);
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
    m.age += realDt;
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
    f.age += realDt;
    f.y -= 58 * realDt;
    if (f.age >= f.dur) fx.floaters.splice(i, 1);
  }

  for (let i = fx.wallFlashes.length - 1; i >= 0; i--) {
    const w = fx.wallFlashes[i];
    w.age += dt;
    if (w.age >= w.dur) fx.wallFlashes.splice(i, 1);
  }

  for (let i = fx.tapRipples.length - 1; i >= 0; i--) {
    const tr = fx.tapRipples[i];
    tr.age += realDt;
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

// 零 shadowBlur 双层锐利线绘制（低端安卓 WebView 帧率翻 2~3 倍）
function strokeGlowLine(ctx, ax, ay, bx, by, outerColor, outerWidth, coreColor, coreWidth) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = outerColor;
  ctx.lineWidth = outerWidth;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();

  if (coreWidth > 0) {
    ctx.strokeStyle = coreColor;
    ctx.lineWidth = coreWidth;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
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

// 顶部「壹 — 贰 — 叁」三回合生死印（目标梯度效应：差最后一印就破境！）
function drawThreeSealsHud(ctx, cx, y, rounds, isOverdrive, beatPulse, isOpeningHook) {
  if (rounds >= 3) {
    // 三印已破：进入燃烧修罗回合数 + 徽章
    ctx.save();
    ctx.translate(cx, y + 6);
    const sc = 1 + beatPulse * 0.05;
    ctx.rotate(-0.04);
    ctx.scale(sc, sc);
    ctx.font = `italic 900 88px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'miter';
    ctx.fillStyle = '#05060c';
    ctx.fillText(`${rounds}`, 6, 8);
    ctx.strokeStyle = '#05060c';
    ctx.lineWidth = 13;
    ctx.strokeText(`${rounds}`, 0, 0);
    ctx.fillStyle = isOverdrive || rounds >= 10 ? '#ffe268' : '#ff3a6c';
    ctx.fillText(`${rounds}`, 0, 0);
    ctx.restore();
    return;
  }

  const labels = ['壹', '贰', '叁'];
  const gap = 96;
  const startX = cx - gap;

  ctx.save();
  // 连接横线
  ctx.strokeStyle = 'rgba(130, 170, 235, 0.28)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(startX, y + 6);
  ctx.lineTo(startX + gap * 2, y + 6);
  ctx.stroke();

  for (let i = 0; i < 3; i++) {
    const sx = startX + i * gap;
    const sy = y + 6;
    const broken = i < rounds;
    const isNext = i === rounds && !isOpeningHook;
    const box = broken ? 62 : isNext ? 60 + beatPulse * 4 : 54;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(broken ? -0.07 : 0);

    // 阴影块
    ctx.fillStyle = '#05060c';
    ctx.fillRect(-box * 0.5 + 5, -box * 0.5 + 6, box, box);

    ctx.fillStyle = broken
      ? '#ff235d'
      : isOpeningHook
        ? '#e68a00'
        : isNext
          ? '#1a2346'
          : '#0f1428';
    ctx.strokeStyle = broken ? '#fff5a6' : isNext ? '#ffd23f' : 'rgba(145, 175, 235, 0.35)';
    ctx.lineWidth = broken || isNext ? 3.5 : 2.5;
    ctx.fillRect(-box * 0.5, -box * 0.5, box, box);
    ctx.strokeRect(-box * 0.5, -box * 0.5, box, box);

    ctx.font = `900 ${broken ? 34 : 30}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = broken ? '#ffffff' : isNext ? '#ffe878' : 'rgba(170, 195, 235, 0.55)';
    ctx.fillText(labels[i], 0, 1);

    // 已破之印：一道凌厉斜白斩痕劈穿！
    if (broken) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-box * 0.62, box * 0.45);
      ctx.lineTo(box * 0.62, -box * 0.45);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

// 玩家视觉母题：纯粹 HDR 居合流光刀气（无硬黑描边，纯白锋芒 + 流动青焰/炽金圣焰）
function drawPlayerBlade(ctx, x, y, headingAngle, isDash, isOverdrive, squashAmt, squashAngle, elapsed = 0) {
  const sprites = getSpriteBank();
  const r = isOverdrive ? PLAYER_RADIUS + 4 : PLAYER_RADIUS + 2;

  if (sprites.orbFire && sprites.orbFire.ready) {
    const pFire = (elapsed * (isDash ? 2.0 : 1.25)) % 1;
    const cell = getFlipbookCell(sprites.orbFire.spec, pFire);
    const fSize = r * (isDash ? 3.6 : 3.2);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(headingAngle + elapsed * 3.2);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = isOverdrive ? 0.85 : 0.65;
    ctx.drawImage(sprites.orbFire.img, cell.sx, cell.sy, cell.sw, cell.sh, -fSize * 0.5, -fSize * 0.5, fSize, fSize);
    ctx.restore();
  }

  ctx.save();
  ctx.translate(x, y);
  if (isDash) {
    ctx.rotate(headingAngle);
    ctx.scale(2.35, 0.64);
  } else if (squashAmt > 0.01) {
    ctx.rotate(squashAngle);
    ctx.scale(1 - squashAmt * 0.36, 1 + squashAmt * 0.4);
  } else {
    ctx.rotate(headingAngle);
  }

  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = isOverdrive ? 'rgba(255, 195, 42, 0.48)' : 'rgba(62, 232, 255, 0.45)';
  ctx.beginPath();
  ctx.moveTo(r * 1.95, 0);
  ctx.lineTo(-r * 0.32, -r * 1.22);
  ctx.lineTo(-r * 1.2, 0);
  ctx.lineTo(-r * 0.32, r * 1.22);
  ctx.closePath();
  ctx.fill();

  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = isOverdrive ? '#fff2a6' : '#ffffff';
  ctx.beginPath();
  ctx.moveTo(r * 1.55, 0);
  ctx.lineTo(-r * 0.25, -r * 0.72);
  ctx.lineTo(-r * 0.92, 0);
  ctx.lineTo(-r * 0.25, r * 0.72);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(r * 1.15, 0);
  ctx.lineTo(-r * 0.18, -r * 0.28);
  ctx.lineTo(-r * 0.58, 0);
  ctx.lineTo(-r * 0.18, r * 0.28);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

// 红影视觉母题：纯光焰能量体（双层错相 TsubuNova 3D 火焰 + 移动高速狂转白红熔核！）
function drawRedDemonGhost(ctx, g, elapsed, isKiller, isOverdrive, isDead, focusAmt) {
  const sprites = getSpriteBank();
  const warmupRatio = Math.min(1, g.age / GHOST_WARMUP_SEC);
  const alpha = g.armed ? 1 : 0.34 + warmupRatio * 0.48;
  const r = isKiller ? GHOST_RADIUS + 4 : GHOST_RADIUS + 1;
  const spin = getGhostSpinAngle(g, isDead);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(g.x, g.y);

  // 外层血色光晕
  ctx.fillStyle = isKiller ? 'rgba(255, 80, 120, 0.42)' : 'rgba(255, 32, 82, 0.34)';
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.75, 0, Math.PI * 2);
  ctx.fill();

  // 双层错相 TsubuNova 3D 体积旋转血焰
  if (sprites.orbFire && sprites.orbFire.ready) {
    const pOuter = ((elapsed * (g.dashing ? 1.75 : 1.12) + g.id * 0.29) % 1 + 1) % 1;
    const pInner = (pOuter + 0.5) % 1;
    const cOuter = getFlipbookCell(sprites.orbFire.spec, pOuter);
    const cInner = getFlipbookCell(sprites.orbFire.spec, pInner);
    const sOuter = r * (g.dashing ? 5.3 : 4.5);
    const sInner = sOuter * 0.62;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * (g.dashing ? 0.94 : 0.84);
    ctx.rotate(spin * 0.65);
    ctx.drawImage(sprites.orbFire.img, cOuter.sx, cOuter.sy, cOuter.sw, cOuter.sh, -sOuter * 0.5, -sOuter * 0.5, sOuter, sOuter);
    ctx.rotate(-spin * 1.6);
    ctx.drawImage(sprites.orbFire.img, cInner.sx, cInner.sy, cInner.sw, cInner.sh, -sInner * 0.5, -sInner * 0.5, sInner, sInner);
    ctx.restore();
  }

  // 高速旋转白红熔核 + 十字血芒
  ctx.save();
  ctx.rotate(spin);
  ctx.fillStyle = isKiller ? '#ffffff' : '#ff4d73';
  const fl = r * (g.dashing ? 1.48 : 1.08);
  const fw = r * 0.22;
  for (let i = 0; i < 2; i++) {
    ctx.rotate(i * Math.PI * 0.5);
    ctx.beginPath();
    ctx.moveTo(fl, 0);
    ctx.lineTo(0, -fw);
    ctx.lineTo(-fl, 0);
    ctx.lineTo(0, fw);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#fff0ec';
  ctx.beginPath();
  ctx.arc(0, 0, r * (g.dashing ? 0.62 : 0.52), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 无敌满格时：所有红焰外圈挂上旋转金色猎杀瞄准环
  if (isOverdrive && !isDead) {
    const pulseR = r * 1.78 + 4 + Math.sin(elapsed * 18) * 2.5;
    ctx.save();
    ctx.rotate(elapsed * 2.4);
    ctx.setLineDash([12, 8]);
    ctx.strokeStyle = '#ffe97a';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#fff9d6';
    ctx.lineWidth = 3;
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI * 0.5 + Math.PI * 0.25;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (pulseR - 5), Math.sin(a) * (pulseR - 5));
      ctx.lineTo(Math.cos(a) * (pulseR + 7), Math.sin(a) * (pulseR + 7));
      ctx.stroke();
    }
    ctx.restore();
  } else if (g.armed && focusAmt > 0.22 && !isDead) {
    ctx.strokeStyle = `rgba(98, 240, 255, ${focusAmt * 0.78})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.72 + 5, 0, Math.PI * 2);
    ctx.stroke();
  } else if (!g.armed) {
    ctx.strokeStyle = '#ff6b93';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, r + (1 - warmupRatio) * 22, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

// 金核视觉母题：炽金日冕圣火恒星（双层错相 TsubuNova 3D 火焰 + 纯白金星芒核）
function drawGoldenSealTarget(ctx, tgt, elapsed, beatPulse, targetLocked, targetBullseye) {
  const sprites = getSpriteBank();
  const pulse = 1 + Math.sin(tgt.pulse) * 0.1 + beatPulse * 0.09;

  const wave = (elapsed * 1.5) % 1;
  ctx.save();
  ctx.strokeStyle = `rgba(255, 214, 72, ${(1 - wave) * 0.56})`;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(tgt.x, tgt.y, TARGET_RADIUS + wave * 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(tgt.x, tgt.y);
  ctx.scale(pulse, pulse);

  // 双层错相炽金圣焰
  if (sprites.orbFire && sprites.orbFire.ready) {
    const pOuter = (elapsed * 1.05) % 1;
    const pInner = (pOuter + 0.5) % 1;
    const cOuter = getFlipbookCell(sprites.orbFire.spec, pOuter);
    const cInner = getFlipbookCell(sprites.orbFire.spec, pInner);
    const sOuter = TARGET_RADIUS * (targetBullseye ? 5.3 : targetLocked ? 4.75 : 4.3);
    const sInner = sOuter * 0.68;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = targetBullseye ? 0.96 : 0.88;
    ctx.rotate(-elapsed * 1.15);
    ctx.drawImage(sprites.orbFire.img, cOuter.sx, cOuter.sy, cOuter.sw, cOuter.sh, -sOuter * 0.5, -sOuter * 0.5, sOuter, sOuter);
    ctx.rotate(elapsed * 3.25);
    ctx.drawImage(sprites.orbFire.img, cInner.sx, cInner.sy, cInner.sw, cInner.sh, -sInner * 0.5, -sInner * 0.5, sInner, sInner);
    ctx.restore();
  }

  // 纯光白金星芒核
  ctx.fillStyle = targetBullseye ? 'rgba(255, 246, 180, 0.52)' : 'rgba(255, 206, 60, 0.36)';
  ctx.beginPath();
  ctx.arc(0, 0, TARGET_RADIUS * 1.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.rotate(elapsed * 1.6);
  ctx.fillStyle = '#fff9d6';
  const sl = TARGET_RADIUS * (targetBullseye ? 1.45 : 1.05);
  const sw = TARGET_RADIUS * 0.26;
  for (let i = 0; i < 2; i++) {
    ctx.rotate(i * Math.PI * 0.5);
    ctx.beginPath();
    ctx.moveTo(sl, 0);
    ctx.lineTo(0, -sw);
    ctx.lineTo(-sl, 0);
    ctx.lineTo(0, sw);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, TARGET_RADIUS * 0.58, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (targetLocked) {
    ctx.save();
    ctx.translate(tgt.x, tgt.y);
    ctx.rotate(-elapsed * (targetBullseye ? 6.5 : 3.2));
    const lockBoxR = TARGET_RADIUS + (targetBullseye ? 15 : 11);
    ctx.strokeStyle = targetBullseye ? '#ffffff' : '#ffd95a';
    ctx.lineWidth = targetBullseye ? 3.5 : 2.4;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI * 0.5);
      ctx.beginPath();
      ctx.moveTo(lockBoxR - 8, -lockBoxR);
      ctx.lineTo(lockBoxR, -lockBoxR);
      ctx.lineTo(lockBoxR, -lockBoxR + 8);
      ctx.stroke();
    }
    if (targetBullseye) {
      ctx.fillStyle = '#ffffff';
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

function renderImpactFrameOverlay(ctx, imp, cx, cy, arenaScale, arenaR) {
  const k = imp.age / imp.dur;
  const firstHalf = k < 0.52;

  ctx.save();
  ctx.fillStyle = firstHalf ? '#030306' : '#f7f8fc';
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);

  const ink = firstHalf ? '#ffffff' : '#05060c';
  drawMangaSpeedlines(ctx, cx, cy, arenaR * 0.65, 1.45, ink, imp.age * 90);

  ctx.translate(cx, cy);
  ctx.scale(arenaScale, arenaScale);

  ctx.strokeStyle = ink;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS, 0, Math.PI * 2);
  ctx.stroke();

  if (imp.hasSlash) {
    const dx = imp.bx - imp.ax;
    const dy = imp.by - imp.ay;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const ext = 240;
    strokeGlowLine(
      ctx,
      imp.ax - ux * ext,
      imp.ay - uy * ext,
      imp.bx + ux * ext,
      imp.by + uy * ext,
      ink,
      firstHalf ? 26 : 16,
      imp.accent,
      8
    );
  }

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

  ctx.save();
  ctx.translate(imp.fx, imp.fy);
  ctx.fillStyle = imp.accent;
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((Math.PI * 0.25) * i + (firstHalf ? 0 : 0.2));
    const rayLen = i % 2 === 0 ? 160 : 95;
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

  const beatPhase = (state.elapsed % BPM_PERIOD) / BPM_PERIOD;
  const beatPulse = isDead ? 0 : Math.pow(1 - beatPhase, 3.2) * (1 - focusAmt * 0.55);

  const deathZoom = isDead ? Math.min(0.09, fx.deathAge * 0.36) : 0;
  const nearMissZoom = fx.nearMissSlowmo > 0 ? 0.055 : 0;
  const zoomFactor = 1 + fx.zoomPunch + deathZoom + nearMissZoom;
  const arenaScale = layout.arenaScale * zoomFactor;

  if (fx.impactFrame) {
    renderImpactFrameOverlay(ctx, fx.impactFrame, cx, cy, arenaScale, layout.arenaR);
    return;
  }

  // 1. 回合变天动态背景
  const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, DESIGN_H * 0.78);
  bg.addColorStop(0, bulletTime ? '#0f2842' : isOverdrive ? '#2d1f0a' : theme.bgInner);
  bg.addColorStop(0.55, theme.bgMid);
  bg.addColorStop(1, theme.bgOuter);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);

  // 1.1 借鉴 magnum-saber：高潮瞬间的少年漫画半调网点（Halftone Dots）边角叠加
  const htAlpha = Math.max(fx.halftoneFlash * 0.75, isDead ? 0.35 : isOverdrive ? 0.18 : 0);
  if (htAlpha > 0.02) {
    const pat = getHalftonePattern(ctx);
    if (pat) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.8, htAlpha);
      ctx.fillStyle = pat;
      // 仅在上下斜角漫画带铺网点，干净不脏画面
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(DESIGN_W, 0);
      ctx.lineTo(DESIGN_W, 240);
      ctx.lineTo(0, 320);
      ctx.closePath();
      ctx.moveTo(0, DESIGN_H);
      ctx.lineTo(DESIGN_W, DESIGN_H);
      ctx.lineTo(DESIGN_W, DESIGN_H - 320);
      ctx.lineTo(0, DESIGN_H - 220);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // 1.2 飘浮火星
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
  const baseDeathLines = isDead ? 0.3 : isOverdrive ? 0.18 + beatPulse * 0.12 : 0;
  drawMangaSpeedlines(
    ctx,
    cx,
    cy,
    layout.arenaR * zoomFactor,
    Math.max(fx.speedlines, baseDeathLines),
    fx.speedlines > baseDeathLines ? fx.speedlineColor : isOverdrive ? '#ffd23f' : '#ff235d',
    state.elapsed
  );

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

  // 2. 竞技场圆盘 + 128 BPM 旋转刻度
  const arenaGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, ARENA_RADIUS);
  arenaGrad.addColorStop(0, isDead ? '#201024' : bulletTime ? '#0d263e' : theme.arenaInner);
  arenaGrad.addColorStop(0.84, '#090c1a');
  arenaGrad.addColorStop(1, '#060812');
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = arenaGrad;
  ctx.fill();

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

  // 3. 历史切弦星图（战斗中保持纯净无残留红线，仅死亡定格高亮致命轨迹）
  const killerId = state.deathInfo ? state.deathInfo.killerId : -1;
  if (isDead) {
    for (let i = 0; i < state.chordsHistory.length; i++) {
      const ch = state.chordsHistory[i];
      const isKiller = ch.id === killerId;
      ctx.beginPath();
      ctx.moveTo(ch.ax, ch.ay);
      ctx.lineTo(ch.bx, ch.by);
      if (isKiller) {
        ctx.strokeStyle = 'rgba(255, 58, 108, 0.96)';
        ctx.lineWidth = 5.5;
      } else if (ch.slain) {
        ctx.strokeStyle = 'rgba(255, 217, 90, 0.22)';
        ctx.lineWidth = 1.5;
      } else {
        ctx.strokeStyle = 'rgba(255, 92, 138, 0.36)';
        ctx.lineWidth = 2;
      }
      ctx.stroke();
    }
  }
  ctx.restore();

  // 3.5 居合刀光撕裂弦（零 shadowBlur 双层锐利绘制）
  for (const st of fx.slashTears) {
    const k = st.age / st.dur;
    const fade = Math.max(0, 1 - k);
    const wOuter = st.width * (1 - k * 0.85) * (k < 0.18 ? 1.45 : 1);
    ctx.save();
    if (fx.chromatic > 0.1 || st.overdrive) {
      const off = 3 + fx.chromatic * 6;
      ctx.globalAlpha = fade * 0.55;
      strokeGlowLine(ctx, st.ax - off, st.ay, st.bx - off, st.by, '#ff1f5a', wOuter * 0.72, null, 0);
      strokeGlowLine(ctx, st.ax + off, st.ay, st.bx + off, st.by, '#38f0ff', wOuter * 0.72, null, 0);
    }
    ctx.globalAlpha = fade * 0.42;
    strokeGlowLine(ctx, st.ax, st.ay, st.bx, st.by, st.color, wOuter * 1.9, null, 0);
    ctx.globalAlpha = fade;
    strokeGlowLine(ctx, st.ax, st.ay, st.bx, st.by, st.color, wOuter, st.coreColor, Math.max(2, wOuter * 0.48));
    ctx.restore();
  }

  // 3.6 全屏次元乱斩交叉剑网（零 shadowBlur 双层高曝！）
  for (const ds of fx.dimensionSlashes) {
    if (ds.delay > 0) continue;
    const k = ds.age / ds.dur;
    const fade = Math.max(0, 1 - k);
    const w = ds.width * (k < 0.16 ? 1.55 : 1 - k * 0.88);
    ctx.save();
    ctx.globalAlpha = fade * 0.36;
    strokeGlowLine(ctx, ds.ax, ds.ay, ds.bx, ds.by, ds.color, w * 2.1, null, 0);
    ctx.globalAlpha = fade;
    strokeGlowLine(ctx, ds.ax, ds.ay, ds.bx, ds.by, ds.color, w, '#ffffff', Math.max(2, w * 0.52));
    ctx.restore();
  }

  // 4. 单拍即斩：玩家滑行时始终自带实时预瞄激光线！
  const p = state.player;
  let targetLocked = false;
  let targetBullseye = false;
  let playerHeading = p.mode === 'dash' ? Math.atan2(p.dashUy, p.dashUx) : p.angle + Math.PI;

  if (!isDead && p.mode === 'orbit') {
    const chord = getAimChord(p);
    playerHeading = chord.dirAngle;
    const dLine = distPointToSegment(
      state.target.x,
      state.target.y,
      p.x,
      p.y,
      chord.endX,
      chord.endY
    );
    targetLocked = dLine <= PLAYER_RADIUS + TARGET_RADIUS + 5;
    targetBullseye = dLine <= BULLSEYE_DIST;

    ctx.save();
    if (state.overdriveReady) {
      strokeGlowLine(ctx, p.x, p.y, chord.endX, chord.endY, 'rgba(255, 195, 40, 0.35)', 18, '#ffe97a', targetBullseye ? 8 : 5.5);
    } else if (targetBullseye) {
      strokeGlowLine(ctx, p.x, p.y, chord.endX, chord.endY, 'rgba(255, 210, 60, 0.38)', 16, '#ffffff', 6);
    } else if (targetLocked) {
      strokeGlowLine(ctx, p.x, p.y, chord.endX, chord.endY, 'rgba(255, 200, 60, 0.3)', 11, '#ffd95a', 4);
    } else {
      strokeGlowLine(
        ctx,
        p.x,
        p.y,
        chord.endX,
        chord.endY,
        bulletTime ? 'rgba(90, 240, 255, 0.32)' : 'rgba(116, 240, 255, 0.22)',
        8,
        bulletTime ? '#8ef8ff' : 'rgba(150, 244, 255, 0.85)',
        2.6
      );
    }

    ctx.beginPath();
    ctx.arc(chord.endX, chord.endY, targetBullseye ? 10 : targetLocked || state.overdriveReady ? 8.5 : 5.5, 0, Math.PI * 2);
    ctx.fillStyle = targetBullseye ? '#ffffff' : state.overdriveReady || targetLocked ? '#ffd95a' : '#74f0ff';
    ctx.fill();

    // 无敌暴走就绪时，落点画出 220px 金色清屏预警圈
    if (state.overdriveReady) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, ARENA_RADIUS - 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.setLineDash([10, 10]);
      ctx.strokeStyle = 'rgba(255, 217, 90, 0.56)';
      ctx.fillStyle = 'rgba(255, 198, 56, 0.08)';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(chord.endX, chord.endY, OVERDRIVE_SHOCKWAVE_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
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

  // 6. 裂纹封印金玉
  if (!isDead) {
    drawGoldenSealTarget(ctx, state.target, state.elapsed, beatPulse, targetLocked, targetBullseye);
  }

  // 7. 猩红鬼刃残魂 + 拦腰斩断飞散半壳
  for (const g of state.ghosts) {
    const isKiller = isDead && g.id === killerId;
    if (g.armed && g.dashing && g.trail.length > 2) {
      ctx.save();
      const startIdx = Math.max(1, g.trail.length - 6);
      const span = g.trail.length - startIdx;
      for (let i = startIdx; i < g.trail.length; i++) {
        const a = g.trail[i - 1];
        const b = g.trail[i];
        if (!a.dashing || !b.dashing) continue;
        if (Math.hypot(b.x - a.x, b.y - a.y) < 3) continue;
        const frac = (i - startIdx + 1) / span;
        ctx.strokeStyle = `rgba(255, 62, 108, ${frac * frac * 0.42})`;
        ctx.lineWidth = GHOST_RADIUS * 0.52 * frac * frac;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawRedDemonGhost(ctx, g, state.elapsed, isKiller, isOverdrive, isDead, focusAmt);
  }

  const sprites = getSpriteBank();
  for (const sg of fx.slicedGhosts) {
    const k = sg.age / sg.dur;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - k * k);
    ctx.translate(sg.x, sg.y);
    ctx.rotate(sg.angle);
    ctx.fillStyle = sg.color;
    ctx.beginPath();
    if (sg.side < 0) ctx.arc(0, 0, sg.r, Math.PI, Math.PI * 2);
    else ctx.arc(0, 0, sg.r, 0, Math.PI);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#fff9d6';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-sg.r, 0);
    ctx.lineTo(sg.r, 0);
    ctx.stroke();
    ctx.restore();
  }

  // 7.5 擦弹高压锯齿闪电弧（零 shadowBlur 双层）
  for (const ga of fx.grazeArcs) {
    const k = ga.age / ga.dur;
    const alpha = Math.max(0, 1 - k);
    const flicker = Math.floor(ga.age * 60) * 1.7 + ga.seed;
    ctx.save();
    ctx.globalAlpha = alpha * 0.4;
    drawLightningBolt(ctx, ga.x1, ga.y1, ga.x2, ga.y2, flicker, '#3deeff', 12 * (1 - k * 0.4), 17);
    ctx.globalAlpha = alpha;
    drawLightningBolt(ctx, ga.x1, ga.y1, ga.x2, ga.y2, flicker, '#3deeff', 5.5 * (1 - k * 0.5), 16);
    drawLightningBolt(ctx, ga.x1, ga.y1, ga.x2, ga.y2, flicker + 3.1, '#ffffff', 2.6, 12);
    ctx.restore();
  }

  // 8. 玩家白刃光梭 + 冲刺幻影切片 + 拖尾
  if (fx.afterimages.length > 0) {
    ctx.save();
    for (const af of fx.afterimages) {
      const k = af.age / af.dur;
      ctx.save();
      ctx.globalAlpha = (1 - k) * 0.42;
      ctx.translate(af.x, af.y);
      ctx.rotate(af.angle);
      ctx.scale(2.1 * (1 - k * 0.25), 0.62);
      ctx.fillStyle = af.overdrive ? '#ffd23f' : '#58eeff';
      ctx.beginPath();
      ctx.moveTo(PLAYER_RADIUS * 1.4, 0);
      ctx.lineTo(-PLAYER_RADIUS * 0.3, -PLAYER_RADIUS * 0.8);
      ctx.lineTo(-PLAYER_RADIUS * 0.9, 0);
      ctx.lineTo(-PLAYER_RADIUS * 0.3, PLAYER_RADIUS * 0.8);
      ctx.closePath();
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
        ? `rgba(255, 214, 72, ${frac * 0.95})`
        : p.mode === 'dash'
          ? `rgba(128, 245, 255, ${frac * 0.88})`
          : `rgba(215, 242, 255, ${frac * 0.42})`;
      ctx.lineWidth = (goldTrail ? PLAYER_RADIUS * 2.1 : p.mode === 'dash' ? PLAYER_RADIUS * 1.6 : PLAYER_RADIUS * 0.95) * frac;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawPlayerBlade(ctx, p.x, p.y, playerHeading, p.mode === 'dash', isOverdrive, fx.squashAmt, fx.squashAngle, state.elapsed);

  // 9. 竞技场外框 + RGB 色散 + 子弹时间刻度环 + 3 格剑气外弧 + 撞壁弧光
  if (fx.chromatic > 0.04) {
    const shift = fx.chromatic * 9;
    ctx.save();
    ctx.globalAlpha = fx.chromatic * 0.75;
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
  // 双层零 shadowBlur 外环
  ctx.strokeStyle = isDead
    ? 'rgba(255, 42, 104, 0.28)'
    : isOverdrive
      ? 'rgba(255, 195, 40, 0.38)'
      : `rgba(${theme.ringRgb}, ${0.18 + beatPulse * 0.2})`;
  ctx.lineWidth = (isOverdrive ? 14 : 11) + beatPulse * 4;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = isDead
    ? 'rgba(255, 66, 114, 0.82)'
    : isOverdrive
      ? '#ffe46e'
      : `rgba(${theme.ringRgb}, ${0.55 + beatPulse * 0.35})`;
  ctx.lineWidth = (isOverdrive ? 5.5 : 4) + beatPulse * 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, ARENA_RADIUS, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  if (!isDead) {
    if (focusAmt > 0.08) {
      ctx.save();
      ctx.rotate(-state.elapsed * 0.55);
      ctx.setLineDash([12, 16]);
      ctx.strokeStyle = `rgba(110, 242, 255, ${focusAmt * 0.72})`;
      ctx.lineWidth = 3.2;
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
      ctx.strokeStyle = filled ? (isOverdrive ? '#fff3a0' : '#ffd23f') : 'rgba(140, 175, 230, 0.18)';
      ctx.lineWidth = filled ? 5.5 : 3;
      ctx.lineCap = 'round';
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

  // 10.2 TsubuNova 16 帧透明 PNG 序列帧爆发（加色混合，3D 体积烈焰 + 余烬一刀斩 + 闪光波纹）
  if (fx.flipbooks && fx.flipbooks.length > 0) {
    for (const fb of fx.flipbooks) {
      const entry = sprites[fb.kind];
      if (!entry || !entry.ready) continue;
      const k = Math.max(0, Math.min(0.9999, fb.age / fb.dur));
      const cell = getFlipbookCell(entry.spec, k);
      const fade = k > 0.78 ? Math.max(0, 1 - (k - 0.78) / 0.22) : 1;
      ctx.save();
      if (fb.additive) ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fade * fb.alpha;
      ctx.translate(fb.x, fb.y);
      ctx.rotate(fb.angle);
      ctx.drawImage(entry.img, cell.sx, cell.sy, cell.sw, cell.sh, -fb.size * 0.5, -fb.size * 0.5, fb.size, fb.size);
      ctx.restore();
    }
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

  // 10.5 巨型日漫拟声词印章（斩!! / 閃!! / 危!! / 破!!）
  for (const ks of fx.kanjiStamps) {
    const k = ks.age / ks.dur;
    const sc = mangaSlamScale(ks.age, 2.7);
    const alpha = k > 0.68 ? Math.max(0, 1 - (k - 0.68) / 0.32) : 1;
    ctx.save();
    ctx.translate(ks.x, ks.y);
    ctx.rotate(ks.angle);
    ctx.scale(sc, sc);
    ctx.globalAlpha = alpha;
    ctx.font = `italic 900 ${ks.size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'miter';
    ctx.fillStyle = '#05060c';
    ctx.fillText(ks.text, 9, 11);
    ctx.strokeStyle = ks.accent;
    ctx.lineWidth = 22;
    ctx.strokeText(ks.text, 0, 0);
    ctx.strokeStyle = '#05060c';
    ctx.lineWidth = 10;
    ctx.strokeText(ks.text, 0, 0);
    ctx.fillStyle = ks.color;
    ctx.fillText(ks.text, 0, 0);
    ctx.restore();
  }

  // 11. 顶部 HUD：「壹-贰-叁」三回合生死印 + 极简挑衅标语 + 3 颗大金珠能量槽（零括号说明书！）
  const maxBannerW = Math.max(260, layout.w - 36);
  if (!isDead) {
    // 详情页顶部模式胶囊
    drawDetailModeBar(ctx, layout, state, archive);
    const rounds = state.collectedCount;
    const taunt = state.isOpeningHook
      ? '开局必杀！点一下斩爆全屏！'
      : isOverdrive
        ? '无敌已满！斩中红鬼即清全屏！'
        : getRoundTaunt(rounds, {
            isOpeningHook: state.isOpeningHook,
            justStrippedPower: state.justStrippedPower,
          });
    if (fx.lastTauntText !== taunt) {
      fx.lastTauntText = taunt;
      fx.tauntPopAge = 0;
    }

    drawThreeSealsHud(ctx, cx, layout.hudTop + 44, rounds, isOverdrive, beatPulse, state.isOpeningHook);

    const tScale = mangaSlamScale(fx.tauntPopAge, 1.16);
    const tJitter = fx.tauntPopAge < 0.16 ? 3.5 * (1 - fx.tauntPopAge / 0.16) : 0;
    drawMangaBannerText(ctx, taunt, cx, layout.hudTop + 128, {
      size: taunt.length > 13 ? 32 : 38,
      color: '#ffffff',
      accent: state.isOpeningHook || isOverdrive
        ? '#e68a00'
        : state.justStrippedPower
          ? '#ff1f5a'
          : rounds >= 10
            ? '#ffb81c'
            : rounds >= 3
              ? '#ff235d'
              : '#1f2647',
      angle: -0.024,
      scale: tScale,
      jitter: tJitter,
      withSlashBar: true,
      maxWidth: maxBannerW,
    });

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `700 20px ${FONT}`;
    ctx.fillStyle = bulletTime ? '#8ef8ff' : 'rgba(140, 236, 255, 0.8)';
    const sub = bulletTime
      ? '⚡ 凝神子弹时间 · 看穿了，点一下斩！'
      : rounds >= 3
        ? `${getRankBadge(rounds)}  ·  得分 ${state.score}`
        : `得分 ${state.score}  ·  斩鬼 ${state.slayCount}`;
    ctx.fillText(sub, cx, layout.hudTop + 174);

    // 3 颗超大菱形金珠槽（极简因果，0 括号说明书）
    const barY = layout.gemBarY;
    const filledCount = isOverdrive ? OVERDRIVE_MAX_CHARGE : state.overdriveCharge;
    const labelText = isOverdrive ? '无敌已满 · 斩红鬼清全屏' : `集满 3 珠 · 无敌清全屏`;

    for (let i = 0; i < OVERDRIVE_MAX_CHARGE; i++) {
      const pos = layout.gemPositions[i];
      const lit = i < filledCount;
      const r = isOverdrive ? 12 + Math.sin(state.elapsed * 16 + i) * 1.8 : lit ? 11.5 : 9;
      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.85, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.85, 0);
      ctx.closePath();
      if (lit) {
        ctx.fillStyle = isOverdrive ? '#fff6a6' : '#ffd23f';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(16, 24, 48, 0.9)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(135, 178, 245, 0.5)';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.font = `800 19px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isOverdrive ? '#ffe878' : 'rgba(220, 234, 255, 0.88)';
    ctx.fillText(labelText, layout.gemPositions[2].x + 24, barY);

    const hint = getGuideHint(rounds, {
      isOpeningHook: state.isOpeningHook,
      justStrippedPower: state.justStrippedPower,
    });
    if (hint) {
      const blink = state.isOpeningHook ? 0.8 + 0.2 * Math.sin(state.elapsed * 8) : 1;
      drawMangaBannerText(ctx, hint, cx, layout.slamY, {
        size: state.isOpeningHook ? 40 : 34,
        color: state.isOpeningHook ? '#fff8b0' : '#ffffff',
        accent: state.isOpeningHook ? '#e68a00' : '#ff235d',
        angle: -0.028,
        alpha: blink,
        withSlashBar: true,
        maxWidth: maxBannerW,
      });
    } else if (layout.isDetail && !bulletTime && rounds < 5) {
      ctx.textAlign = 'center';
      ctx.font = `700 20px ${FONT}`;
      ctx.fillStyle = 'rgba(150, 238, 255, 0.72)';
      ctx.fillText('点一下立刻斩出 · 按住屏幕进子弹时间微调', cx, layout.slamY + 12);
    }
    ctx.restore();
  } else if (state.deathInfo) {
    // 12. 居中暗黑赛博结算面板（与 WebGL2 HUD 层完全一致）
    drawGameOverModal(ctx, layout, state, fx, bestRounds, archive, DESIGN_W, DESIGN_H);
    drawDetailModeBar(ctx, layout, state, archive);
  }

  // 12.5 飞行充能流光珠（屏幕级坐标，从金玉/红鬼爆点划弧砸进顶部 3 颗大金珠！）
  for (const orb of fx.chargeOrbs) {
    const t = orb.age / orb.dur;
    const inv = 1 - t;
    const ox = inv * inv * orb.sx + 2 * inv * t * orb.cx + t * t * orb.ex;
    const oy = inv * inv * orb.sy + 2 * inv * t * orb.cy + t * t * orb.ey;
    const r = 11 * (1 - t * 0.25);
    ctx.save();
    ctx.fillStyle = 'rgba(255, 210, 60, 0.38)';
    ctx.beginPath();
    ctx.arc(ox, oy, r * 2.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff9c4';
    ctx.beginPath();
    ctx.arc(ox, oy, r, 0, Math.PI * 2);
    ctx.fill();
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
