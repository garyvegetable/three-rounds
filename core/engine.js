// 《三回合》纯规则与几何物理引擎（拔刀两拍 + 斩影暴走反杀 + 每日同序种子，零 DOM 依赖）

export const ARENA_RADIUS = 264;
export const PLAYER_RADIUS = 13;
export const GHOST_RADIUS = 11;
export const TARGET_RADIUS = 18;
export const TRACK_RADIUS = ARENA_RADIUS - PLAYER_RADIUS;

export const ORBIT_ANGULAR_SPEED = 1.85; // rad/s，标准基准贴壁滑行速度
export const AIM_MAX_SWEEP = 1.15; // rad（约 ±65.9°），覆盖全场 97% 有效区域
export const AIM_SWEEP_SPEED = 2.45; // rad/s，标准基准拔刀扫线速度
export const DASH_SPEED = 1040; // px/s，凌厉斩出速度

export const GHOST_WARMUP_SEC = 0.85; // 残影出生预警期，绝不贴脸秒杀
export const GHOST_ARM_SAFE_DIST = 48; // 解除预警时的最小安全间距
export const MAX_PRE_DASH_RECORD_SEC = 1.45; // 发呆截断上限，保持残影周期紧凑凶猛

export const HIT_DIST = PLAYER_RADIUS + GHOST_RADIUS - 4; // 4px 宽容度，绝不冤死
export const GRAZE_DIST = HIT_DIST + 38; // 极限擦弹判定环
export const SLAY_DIST = PLAYER_RADIUS + GHOST_RADIUS + 14; // 暴走斩影宽容斩杀半径
export const OVERDRIVE_SHOCKWAVE_RADIUS = 220; // 暴走落地引爆的大半屏炽金清场冲击波半径
export const BULLSEYE_DIST = 11; // 激光穿心暴击距离阈值
export const OVERDRIVE_MAX_CHARGE = 4; // 普通吃核+1、穿心/擦弹+2，满4格触发无敌斩影+金环清场

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

/**
 * 阶梯难度曲线 + 隐形动态降难（DDA）参数表：
 * - 回合 0~2（破冰期）：低扫速 + 慢影子 + 宽松触发，第 1 刀稳中
 * - 回合 3~7（爬坡期）：平滑提速至标准强度
 * - 回合 8+（修罗场）：逐步冲刺到高手极限
 * - assist (0~1)：当玩家近期瞄准耗时过长或连续空刀时，隐形下调扫速与影子速，并提前拉起凝神子弹时间
 */
export function getDifficultyProfile(state) {
  const rounds = state ? state.collectedCount || 0 : 0;
  const assist = state && state.dda ? clamp(state.dda.assist || 0, 0, 1) : 0;

  let baseOrbit;
  let baseSweep;
  let baseGhostScale;

  if (rounds <= 2) {
    const t = rounds / 2;
    baseOrbit = lerp(1.32, 1.52, t);
    baseSweep = lerp(1.42, 1.72, t);
    baseGhostScale = lerp(0.66, 0.78, t);
  } else if (rounds <= 7) {
    const t = (rounds - 2) / 5;
    baseOrbit = lerp(1.52, 1.85, t);
    baseSweep = lerp(1.72, 2.38, t);
    baseGhostScale = lerp(0.78, 1.0, t);
  } else {
    const t = Math.min(1, (rounds - 7) / 8);
    baseOrbit = lerp(1.85, 2.12, t);
    baseSweep = lerp(2.38, 2.82, t);
    baseGhostScale = lerp(1.0, 1.16, t);
  }

  // DDA 托底：最多温柔下调 25% 扫速与影子速，且绝不削弱高手连斩上限
  const ddaMult = 1 - assist * 0.25;
  const orbitSpeed = baseOrbit * (1 - assist * 0.14);
  const sweepSpeed = Math.max(1.12, baseSweep * ddaMult);
  const ghostTimeScale = Math.max(0.55, baseGhostScale * ddaMult);
  // 凝神子弹时间自动触发门槛：正常 0.95s，玩家瞄准吃力时提前到 0.60s
  const focusTriggerSec = lerp(0.95, 0.6, assist);
  // 扫过金核时的隐形准星磁吸倍率（越吃力吸附越稳）
  const stickyMult = lerp(0.6, 0.46, assist);

  return {
    rounds,
    assist,
    orbitSpeed,
    sweepSpeed,
    ghostTimeScale,
    focusTriggerSec,
    stickyMult,
  };
}

function updateDdaAfterDash(state, collected, aimDuration) {
  const dda = state.dda;
  if (!dda) return;

  if (Number.isFinite(aimDuration) && aimDuration > 0) {
    dda.recentAimTimes.push(Math.min(4.5, aimDuration));
    if (dda.recentAimTimes.length > 4) dda.recentAimTimes.shift();
  }

  if (collected) {
    dda.missStreak = 0;
    if (aimDuration > 0 && aimDuration <= 0.95) {
      dda.fastHitStreak += 1;
    } else {
      dda.fastHitStreak = 0;
    }
  } else {
    dda.missStreak += 1;
    dda.fastHitStreak = 0;
  }

  const avgAim =
    dda.recentAimTimes.length > 0
      ? dda.recentAimTimes.reduce((s, v) => s + v, 0) / dda.recentAimTimes.length
      : 0;

  // 慢瞄（>1.35s）或连续空刀推高托底系数；连续快速一刀命中则迅速恢复全速
  const slowScore = clamp((avgAim - 1.35) / 1.35, 0, 1);
  const missScore = clamp(dda.missStreak * 0.35, 0, 0.85);
  let targetAssist = clamp(Math.max(slowScore, missScore), 0, 1);

  if (dda.fastHitStreak >= 2) {
    targetAssist = Math.max(0, targetAssist - 0.55);
  }

  dda.assist = clamp(lerp(dda.assist, targetAssist, targetAssist > dda.assist ? 0.65 : 0.45), 0, 1);
}

export function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailySeed(dateKey = getTodayKey()) {
  let h = 2166136261 >>> 0;
  const str = String(dateKey || '2026-01-01');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 0x7ffffffe) + 1;
}

function createRng(seed = 1) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

export function distPointToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-8) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  const cx = ax + t * vx;
  const cy = ay + t * vy;
  return Math.hypot(px - cx, py - cy);
}

/**
 * 计算玩家在当前圆壁位置与 aimOffset 偏角下对应的精确圆内切弦终点。
 */
export function getAimChord(player, trackR = TRACK_RADIUS) {
  const inwardAngle = player.angle + Math.PI;
  const dirAngle = inwardAngle + player.aimOffset;
  const ux = Math.cos(dirAngle);
  const uy = Math.sin(dirAngle);
  const length = Math.max(trackR * 0.4, 2 * trackR * Math.cos(player.aimOffset));
  const endX = player.x + ux * length;
  const endY = player.y + uy * length;
  const endAngle = Math.atan2(endY, endX);
  return { endX, endY, endAngle, ux, uy, length, dirAngle };
}

function spawnNextTarget(state) {
  const rng = state._rng;
  const px = state.player.x;
  const py = state.player.y;
  const prevX = state.target ? state.target.x : 0;
  const prevY = state.target ? state.target.y : 0;

  // 前 2 回合优先刷在中圈好打安全区，避免新手遇贴墙极端角度
  const rounds = state.collectedCount || 0;
  const minFrac = rounds < 2 ? 0.16 : 0.14;
  const maxFrac = rounds < 2 ? 0.42 : rounds < 5 ? 0.56 : 0.68;

  let best = { x: 0, y: 0 };
  for (let attempt = 0; attempt < 24; attempt++) {
    const r = (minFrac + (maxFrac - minFrac) * Math.sqrt(rng())) * ARENA_RADIUS;
    const a = rng() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    const dPlayer = Math.hypot(x - px, y - py);
    const dPrev = Math.hypot(x - prevX, y - prevY);
    if (dPlayer >= ARENA_RADIUS * 0.62 && dPrev >= ARENA_RADIUS * 0.34) {
      best = { x, y };
      break;
    }
    best = { x, y };
  }
  return {
    x: best.x,
    y: best.y,
    pulse: 0,
    spawnAge: 0,
  };
}

export function createGameState({
  mode = 'endless', // 'endless' | 'daily'
  dateKey = getTodayKey(),
  seed,
} = {}) {
  const resolvedSeed =
    seed != null
      ? seed
      : mode === 'daily'
        ? getDailySeed(dateKey)
        : ((Date.now() ^ Math.floor(Math.random() * 1e6)) & 0x7fffffff) || 1;
  const rng = createRng(resolvedSeed);
  const startAngle = -Math.PI * 0.5;
  const startX = Math.cos(startAngle) * TRACK_RADIUS;
  const startY = Math.sin(startAngle) * TRACK_RADIUS;

  return {
    mode,
    dateKey,
    seed: resolvedSeed,
    _rng: rng,
    phase: 'playing', // 'playing' | 'gameover'
    elapsed: 0,
    score: 0,
    collectedCount: 0,
    grazeCount: 0,
    bullseyeCount: 0,
    slayCount: 0,
    overdriveCharge: 0,
    overdriveReady: false,
    focusBulletTime: 0, // 0~1：居合凝神自动子弹时间强度（瞄准超时 / 影子贴脸感应 / 详情页按住）
    manualFocus: false, // 详情页按住屏幕主动开启凝神
    dda: {
      assist: 0,
      recentAimTimes: [],
      missStreak: 0,
      fastHitStreak: 0,
      lastAimDuration: 0,
    },
    nextGhostId: 1,
    player: {
      mode: 'orbit', // 'orbit' | 'aim' | 'dash'
      angle: startAngle,
      orbitDir: 1,
      x: startX,
      y: startY,
      aimOffset: 0,
      aimSweepDir: 1,
      aimAge: 0,
      dashStartX: startX,
      dashStartY: startY,
      dashEndX: startX,
      dashEndY: startY,
      dashEndAngle: startAngle,
      dashDist: 0,
      dashTraveled: 0,
      dashUx: 0,
      dashUy: 1,
      dashGrazes: 0,
      dashSlays: 0,
      dashFullCleared: false,
      overdriveActive: false,
      grazedIds: new Set(),
      trail: [],
    },
    target: {
      x: 0,
      y: 0,
      pulse: 0,
      spawnAge: 0,
    },
    recording: {
      points: [{ t: 0, x: startX, y: startY, state: 'orbit' }],
      clock: 0,
      lastDashStartT: null,
      lastChord: null,
      collectedThisRound: false,
      lastSampleAt: 0,
    },
    ghosts: [],
    chordsHistory: [],
    deathInfo: null,
  };
}

function addOverdriveCharge(state, events, amount = 1) {
  if (state.overdriveReady || state.player.overdriveActive || amount <= 0) return 0;
  const before = state.overdriveCharge;
  state.overdriveCharge = Math.min(OVERDRIVE_MAX_CHARGE, state.overdriveCharge + amount);
  const gained = state.overdriveCharge - before;
  if (state.overdriveCharge >= OVERDRIVE_MAX_CHARGE) {
    state.overdriveReady = true;
    events.push({ type: 'overdrive_ready' });
  }
  return gained;
}

/**
 * 拔刀两拍单击入口：
 * - orbit -> 进入 aim（钉在圆壁，激光开始横扫全场），返回 'aim'
 * - aim   -> 锁定当前激光角并全速 dash 斩出（若暴走就绪则升级为炽金无敌斩），返回 'dash'
 * - dash  -> 一击定生死，忽略点击，返回 false
 */
export function triggerTap(state) {
  if (state.phase !== 'playing') return false;
  const p = state.player;

  if (p.mode === 'orbit') {
    p.mode = 'aim';
    p.aimOffset = -p.orbitDir * AIM_MAX_SWEEP * 0.72;
    p.aimSweepDir = p.orbitDir;
    p.aimAge = 0;
    state.recording.points.push({
      t: state.recording.clock,
      x: p.x,
      y: p.y,
      state: 'aim',
    });
    return 'aim';
  }

  if (p.mode === 'aim') {
    const chord = getAimChord(p, TRACK_RADIUS);
    if (state.dda) state.dda.lastAimDuration = p.aimAge;
    state.focusBulletTime = 0;
    state.manualFocus = false;
    p.mode = 'dash';
    p.dashStartX = p.x;
    p.dashStartY = p.y;
    p.dashEndX = chord.endX;
    p.dashEndY = chord.endY;
    p.dashEndAngle = chord.endAngle;
    p.dashDist = chord.length;
    p.dashTraveled = 0;
    p.dashUx = chord.ux;
    p.dashUy = chord.uy;
    p.dashGrazes = 0;
    p.dashSlays = 0;
    p.dashFullCleared = false;
    p.grazedIds.clear();

    if (state.overdriveReady) {
      p.overdriveActive = true;
      state.overdriveReady = false;
      state.overdriveCharge = 0;
    } else {
      p.overdriveActive = false;
    }

    state.recording.lastDashStartT = state.recording.clock;
    state.recording.lastChord = {
      ax: p.x,
      ay: p.y,
      bx: chord.endX,
      by: chord.endY,
    };
    state.recording.points.push({
      t: state.recording.clock,
      x: p.x,
      y: p.y,
      state: 'dash',
    });
    return 'dash';
  }

  return false;
}

export function sampleGhostPosition(ghost, localTime) {
  const pts = ghost.points;
  if (!pts || pts.length === 0) return { x: 0, y: 0, state: 'orbit', dashing: false };
  if (pts.length === 1 || ghost.duration <= 1e-5) {
    const st = pts[0].state || (pts[0].dashing ? 'dash' : 'orbit');
    return { x: pts[0].x, y: pts[0].y, state: st, dashing: st === 'dash' };
  }

  const dur = ghost.duration;
  const period = dur * 2;
  let m = localTime % period;
  if (m < 0) m += period;
  const t = m <= dur ? m : period - m;

  let lo = 0;
  let hi = pts.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= t) lo = mid;
    else hi = mid;
  }

  const a = pts[lo];
  const b = pts[hi];
  const span = b.t - a.t;
  const k = span > 1e-6 ? Math.max(0, Math.min(1, (t - a.t) / span)) : 0;
  const sa = a.state || (a.dashing ? 'dash' : 'orbit');
  const sb = b.state || (b.dashing ? 'dash' : 'orbit');
  const st = sa === 'dash' || sb === 'dash' ? 'dash' : sa === 'aim' || sb === 'aim' ? 'aim' : 'orbit';
  return {
    x: a.x + (b.x - a.x) * k,
    y: a.y + (b.y - a.y) * k,
    state: st,
    dashing: st === 'dash',
  };
}

function commitGhost(state) {
  const rec = state.recording;
  const pts = rec.points;
  if (pts.length < 2) return null;

  const endT = rec.clock;
  const dashStartT = rec.lastDashStartT != null ? rec.lastDashStartT : Math.max(0, endT - 0.5);
  const cutoffT = Math.max(0, dashStartT - MAX_PRE_DASH_RECORD_SEC);

  const trimmed = [];
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].t >= cutoffT) {
      trimmed.push({
        t: pts[i].t - cutoffT,
        x: pts[i].x,
        y: pts[i].y,
        state: pts[i].state,
      });
    }
  }
  if (trimmed.length < 2) {
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    trimmed.length = 0;
    trimmed.push({ t: 0, x: a.x, y: a.y, state: a.state });
    trimmed.push({ t: Math.max(0.4, b.t - a.t), x: b.x, y: b.y, state: b.state });
  } else {
    const t0 = trimmed[0].t;
    for (const pt of trimmed) pt.t -= t0;
  }

  const duration = Math.max(0.4, trimmed[trimmed.length - 1].t);
  const id = state.nextGhostId++;
  const first = trimmed[0];

  const ghost = {
    id,
    bornAt: state.elapsed,
    age: 0,
    playTime: 0,
    armed: false,
    duration,
    points: trimmed,
    chord: rec.lastChord ? { ...rec.lastChord } : null,
    x: first.x,
    y: first.y,
    state: first.state || 'orbit',
    dashing: first.state === 'dash',
    trail: [],
  };

  state.ghosts.push(ghost);
  if (ghost.chord) {
    state.chordsHistory.push({
      id,
      slain: false,
      ...ghost.chord,
    });
  }

  const p = state.player;
  rec.points = [{ t: 0, x: p.x, y: p.y, state: 'orbit' }];
  rec.clock = 0;
  rec.lastDashStartT = null;
  rec.lastChord = null;
  rec.collectedThisRound = false;
  rec.lastSampleAt = 0;

  return ghost;
}

/**
 * 推进一帧仿真，返回事件数组：'collect' | 'wall' | 'ghost_spawn' | 'graze' | 'overdrive_ready' | 'slay' | 'death'
 */
export function stepGame(state, dt) {
  if (state.phase !== 'playing' || dt <= 0) return [];
  const safeDt = Math.min(dt, 0.05);
  const events = [];
  const p = state.player;

  state.elapsed += safeDt;
  state.target.pulse += safeDt * 4.5;
  state.target.spawnAge += safeDt;

  const prevX = p.x;
  const prevY = p.y;
  const wasOverdriveDash = p.mode === 'dash' && p.overdriveActive;
  const diff = getDifficultyProfile(state);

  // 0. 居合凝神 · 自动子弹时间（瞄准耗时超过阈值 / 影子逼近危险距离 / 详情页按住触发）
  let desiredFocus = 0;
  if (p.mode === 'aim') {
    if (state.manualFocus) {
      desiredFocus = 1;
    } else {
      if (p.aimAge >= diff.focusTriggerSec) {
        desiredFocus = Math.max(desiredFocus, clamp((p.aimAge - diff.focusTriggerSec) / 0.35, 0, 1));
      }
      // 死神本能感应：瞄准时有活跃影子贴近 110px 以内，自动拉起子弹时间给你留出刀反应
      for (let i = 0; i < state.ghosts.length; i++) {
        const g = state.ghosts[i];
        if (!g.armed) continue;
        const dNear = Math.hypot(g.x - p.x, g.y - p.y);
        if (dNear < 110) {
          desiredFocus = Math.max(desiredFocus, clamp((110 - dNear) / 48, 0.45, 0.92));
        }
      }
    }
    const rate = desiredFocus > state.focusBulletTime ? 7.5 : 4.5;
    state.focusBulletTime += (desiredFocus - state.focusBulletTime) * Math.min(1, rate * safeDt);
  } else {
    state.focusBulletTime = Math.max(0, state.focusBulletTime - safeDt * 12);
  }

  // 1. 推进玩家运动
  let landedThisStep = false;
  if (p.mode === 'orbit') {
    p.angle += p.orbitDir * diff.orbitSpeed * safeDt;
    p.x = Math.cos(p.angle) * TRACK_RADIUS;
    p.y = Math.sin(p.angle) * TRACK_RADIUS;
  } else if (p.mode === 'aim') {
    p.aimAge += safeDt;

    // 隐形准星吸附（Sticky Aim）：激光扫进金核命中带时减速咬住，滑出立刻恢复
    const curChord = getAimChord(p, TRACK_RADIUS);
    const dLine = distPointToSegment(
      state.target.x,
      state.target.y,
      p.x,
      p.y,
      curChord.endX,
      curChord.endY
    );
    const inTargetBand = dLine <= PLAYER_RADIUS + TARGET_RADIUS + 8;
    const stickyScale = inTargetBand ? diff.stickyMult : 1.0;

    // 子弹时间扫速同步变慢（最低 0.52x），既方便瞄准又不至于原地冻住
    const focusSweepScale = lerp(1.0, 0.52, state.focusBulletTime);
    const effSweep = diff.sweepSpeed * stickyScale * focusSweepScale;

    p.aimOffset += p.aimSweepDir * effSweep * safeDt;
    if (p.aimOffset >= AIM_MAX_SWEEP) {
      p.aimOffset = AIM_MAX_SWEEP;
      p.aimSweepDir = -1;
    } else if (p.aimOffset <= -AIM_MAX_SWEEP) {
      p.aimOffset = -AIM_MAX_SWEEP;
      p.aimSweepDir = 1;
    }
  } else {
    const spd = p.overdriveActive ? DASH_SPEED * 1.15 : DASH_SPEED;
    p.dashTraveled += spd * safeDt;
    if (p.dashTraveled >= p.dashDist) {
      p.x = p.dashEndX;
      p.y = p.dashEndY;
      p.angle = p.dashEndAngle;
      p.mode = 'orbit';
      p.orbitDir = -p.orbitDir;
      landedThisStep = true;
    } else {
      p.x = p.dashStartX + p.dashUx * p.dashTraveled;
      p.y = p.dashStartY + p.dashUy * p.dashTraveled;
    }
  }

  p.trail.push({
    x: p.x,
    y: p.y,
    dashing: p.mode === 'dash' || landedThisStep,
    overdrive: wasOverdriveDash,
  });
  if (p.trail.length > 18) p.trail.shift();

  const rec = state.recording;
  rec.clock += safeDt;
  if (landedThisStep || rec.clock - rec.lastSampleAt >= 1 / 65) {
    rec.points.push({
      t: rec.clock,
      x: p.x,
      y: p.y,
      state: p.mode,
    });
    rec.lastSampleAt = rec.clock;
  }

  // 2. 连续检测：吃金核 + 穿心暴击判定
  const dTarget = distPointToSegment(
    state.target.x,
    state.target.y,
    prevX,
    prevY,
    p.x,
    p.y
  );
  if (dTarget <= PLAYER_RADIUS + TARGET_RADIUS + 4) {
    const tx = state.target.x;
    const ty = state.target.y;
    const chordDist =
      p.mode === 'dash' || landedThisStep
        ? distPointToSegment(tx, ty, p.dashStartX, p.dashStartY, p.dashEndX, p.dashEndY)
        : dTarget;
    const bullseye = (p.mode === 'dash' || landedThisStep) && chordDist <= BULLSEYE_DIST;
    state.collectedCount += 1;
    if (bullseye) {
      state.bullseyeCount += 1;
    }
    const chargeGain = addOverdriveCharge(state, events, bullseye ? 2 : 1);
    const baseGain = 100 + state.ghosts.length * 25;
    const gain = bullseye ? baseGain * 2 : baseGain;
    state.score += gain;
    rec.collectedThisRound = true;
    events.push({
      type: 'collect',
      x: tx,
      y: ty,
      gain,
      bullseye,
      chargeGain,
      comboIndex: state.collectedCount,
    });
    state.target = spawnNextTarget(state);
  }

  // 3. 推进所有影子 & 检测暴走斩杀 / 碰撞 / 擦弹
  // 凝神子弹时间期间，场上影子时间流速最低放缓至 0.28x，彻底消除“瞄准被贴墙堵死”
  const focusGhostScale = lerp(1.0, 0.28, state.focusBulletTime);
  const effectiveGhostDt = safeDt * diff.ghostTimeScale * focusGhostScale;

  for (let i = state.ghosts.length - 1; i >= 0; i--) {
    const g = state.ghosts[i];
    g.age += safeDt;
    g.playTime = (g.playTime != null ? g.playTime : g.age - safeDt) + effectiveGhostDt;
    const pos = sampleGhostPosition(g, g.playTime);
    g.x = pos.x;
    g.y = pos.y;
    g.state = pos.state;
    g.dashing = pos.dashing;

    g.trail.push({ x: g.x, y: g.y, dashing: g.dashing });
    if (g.trail.length > 12) g.trail.shift();

    if (!g.armed && g.age >= GHOST_WARMUP_SEC) {
      const distNow = Math.hypot(g.x - p.x, g.y - p.y);
      if (distNow >= GHOST_ARM_SAFE_DIST) {
        g.armed = true;
      }
    }

    const dGhost = distPointToSegment(g.x, g.y, prevX, prevY, p.x, p.y);

    // 暴走斩影状态：无敌！只要斩中任意一颗红影，立刻触发“次元乱斩 · 全屏清场”！
    if (wasOverdriveDash) {
      if (dGhost <= SLAY_DIST) {
        const originX = g.x;
        const originY = g.y;
        const primaryId = g.id;
        // 按离首杀点距离排序，清空全场所有红影
        const ordered = state.ghosts
          .slice()
          .sort(
            (a, b) =>
              Math.hypot(a.x - originX, a.y - originY) -
              Math.hypot(b.x - originX, b.y - originY)
          );
        const targets = [];
        let totalBonus = 0;
        for (const victim of ordered) {
          const hist = state.chordsHistory.find((c) => c.id === victim.id);
          if (hist) hist.slain = true;
          state.slayCount += 1;
          p.dashSlays += 1;
          const bonus = 400 * p.dashSlays;
          state.score += bonus;
          totalBonus += bonus;
          targets.push({ id: victim.id, x: victim.x, y: victim.y, bonus });
        }
        state.ghosts.length = 0;
        // 触发全屏清场的大招回合免生新影，给玩家干干净净的真空喘息爽感！
        p.dashFullCleared = true;
        rec.collectedThisRound = false;
        events.push({
          type: 'slay',
          ghostId: primaryId,
          x: originX,
          y: originY,
          bonus: totalBonus,
          streak: targets.length,
          fullClear: true,
        });
        events.push({
          type: 'overdrive_full_clear',
          x: originX,
          y: originY,
          targets,
          totalBonus,
        });
        break;
      }
      continue;
    }

    if (!g.armed) continue;

    if (dGhost <= HIT_DIST) {
      state.phase = 'gameover';
      const ageSec = Math.max(1, Math.round(state.elapsed - g.bornAt));
      state.deathInfo = {
        killerId: g.id,
        ageSec,
        x: (p.x + g.x) * 0.5,
        y: (p.y + g.y) * 0.5,
        totalGhosts: state.collectedCount,
        activeGhosts: state.ghosts.length,
        score: state.score,
        grazeCount: state.grazeCount,
        bullseyeCount: state.bullseyeCount,
        slayCount: state.slayCount,
        mode: state.mode,
        dateKey: state.dateKey,
      };
      events.push({
        type: 'death',
        killerId: g.id,
        ageSec,
        x: state.deathInfo.x,
        y: state.deathInfo.y,
      });
      return events;
    }

    if ((p.mode === 'dash' || landedThisStep) && dGhost <= GRAZE_DIST && !p.grazedIds.has(g.id)) {
      p.grazedIds.add(g.id);
      p.dashGrazes += 1;
      state.grazeCount += 1;
      const chargeGain = addOverdriveCharge(state, events, 2);
      const grazeBonus = 50 * p.dashGrazes;
      state.score += grazeBonus;
      const ageSec = Math.max(1, Math.round(state.elapsed - g.bornAt));
      events.push({
        type: 'graze',
        ghostId: g.id,
        ageSec,
        streak: p.dashGrazes,
        bonus: grazeBonus,
        chargeGain,
        x: (p.x + g.x) * 0.5,
        y: (p.y + g.y) * 0.5,
        px: p.x,
        py: p.y,
        gx: g.x,
        gy: g.y,
      });
    }
  }

  // 4. 撞壁结算：若本刀为暴走无敌斩且落点金环内命中任意红影，同样链式引爆全屏清场！
  if (landedThisStep) {
    if (wasOverdriveDash) {
      const hitInRing = state.ghosts.some(
        (g) => Math.hypot(g.x - p.x, g.y - p.y) <= OVERDRIVE_SHOCKWAVE_RADIUS
      );
      if (hitInRing) {
        const ordered = state.ghosts
          .slice()
          .sort(
            (a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)
          );
        const targets = [];
        let totalBonus = 0;
        for (const victim of ordered) {
          const hist = state.chordsHistory.find((c) => c.id === victim.id);
          if (hist) hist.slain = true;
          state.slayCount += 1;
          p.dashSlays += 1;
          const bonus = 350 * p.dashSlays;
          state.score += bonus;
          totalBonus += bonus;
          targets.push({ id: victim.id, x: victim.x, y: victim.y, bonus });
        }
        state.ghosts.length = 0;
        p.dashFullCleared = true;
        rec.collectedThisRound = false;
        events.push({
          type: 'overdrive_full_clear',
          x: p.x,
          y: p.y,
          targets,
          totalBonus,
        });
      } else {
        events.push({
          type: 'overdrive_shockwave',
          x: p.x,
          y: p.y,
          radius: OVERDRIVE_SHOCKWAVE_RADIUS,
          blasted: [],
          totalSlaysThisDash: p.dashSlays,
        });
      }
    }

    p.overdriveActive = false;
    updateDdaAfterDash(state, rec.collectedThisRound || p.dashFullCleared, state.dda ? state.dda.lastAimDuration : 0);
    events.push({ type: 'wall', x: p.x, y: p.y });
    if (rec.collectedThisRound && !p.dashFullCleared) {
      const ghost = commitGhost(state);
      if (ghost) {
        events.push({ type: 'ghost_spawn', ghostId: ghost.id, x: ghost.x, y: ghost.y });
      }
    } else if (p.dashFullCleared) {
      rec.collectedThisRound = false;
      rec.points = [{ t: 0, x: p.x, y: p.y, state: 'orbit' }];
      rec.clock = 0;
    }
  }

  return events;
}
