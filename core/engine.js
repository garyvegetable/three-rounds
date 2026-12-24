// 《三回合》纯规则与几何物理引擎（单拍即斩 + 倒叙开场必杀 + 3珠全屏次元斩 + 凝神子弹时间 + 每日同序，零 DOM 依赖）

export const ARENA_RADIUS = 264;
export const PLAYER_RADIUS = 13;
export const GHOST_RADIUS = 12;
export const TARGET_RADIUS = 19;
export const TRACK_RADIUS = ARENA_RADIUS - PLAYER_RADIUS;

export const ORBIT_ANGULAR_SPEED = 1.65; // rad/s，基准贴壁滑行速度
export const AIM_MAX_SWEEP = 0.92; // rad（约 ±52.7°），单拍实时预瞄扫摆幅度
export const AIM_SWEEP_SPEED = 1.75; // rad/s，基准预瞄线扫摆速度
export const DASH_SPEED = 1120; // px/s，极致凌厉居合斩速

export const GHOST_WARMUP_SEC = 1.05; // 残影出生预警期，绝不贴脸秒杀
export const GHOST_ARM_SAFE_DIST = 54; // 解除预警时的最小安全间距
export const MAX_PRE_DASH_RECORD_SEC = 1.45; // 发呆截断上限，保持红鬼轨迹紧凑

export const HIT_DIST = PLAYER_RADIUS + GHOST_RADIUS - 5; // 5px 宽容度，绝不冤死
export const GRAZE_DIST = HIT_DIST + 42; // 极限擦弹判定环（触发「危!!」近失慢动作）
export const SLAY_DIST = PLAYER_RADIUS + GHOST_RADIUS + 16; // 无敌斩影宽容触发半径
export const OVERDRIVE_SHOCKWAVE_RADIUS = 220; // 无敌落点保底链式清屏半径
export const BULLSEYE_DIST = 12; // 穿心暴击距离阈值
export const OVERDRIVE_MAX_CHARGE = 3; // 极简铁律：3 颗金珠亮满即燃金无敌，斩中任意红鬼清全屏！

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

/**
 * 阶梯难度坡道 + 隐形动态降难（DDA）：
 * - 开局第 0 刀（倒叙必杀）极慢极稳，0.2s 内必爽全屏清场
 * - 0~2 回合（破印期）：温和滑速 + 柔和红鬼速度，确保人人都能逼近第 3 回合
 * - 3~7 回合（修罗爬坡）：逐步加压
 * - 8+ 回合（斩神修罗场）：保留极限高速爽感
 */
export function getDifficultyProfile(state) {
  const rounds = state ? state.collectedCount || 0 : 0;
  const assist = state && state.dda ? clamp(state.dda.assist || 0, 0, 1) : 0;

  let baseOrbit;
  let baseSweep;
  let baseGhostScale;

  if (rounds <= 2) {
    const t = rounds / 2;
    baseOrbit = lerp(1.15, 1.42, t);
    baseSweep = lerp(1.18, 1.52, t);
    baseGhostScale = lerp(0.64, 0.78, t);
  } else if (rounds <= 7) {
    const t = (rounds - 2) / 5;
    baseOrbit = lerp(1.42, 1.78, t);
    baseSweep = lerp(1.52, 2.08, t);
    baseGhostScale = lerp(0.78, 1.0, t);
  } else {
    const t = Math.min(1, (rounds - 7) / 8);
    baseOrbit = lerp(1.78, 2.05, t);
    baseSweep = lerp(2.08, 2.55, t);
    baseGhostScale = lerp(1.0, 1.16, t);
  }

  const ddaMult = 1 - assist * 0.26;
  const orbitSpeed = baseOrbit * (1 - assist * 0.16);
  const sweepSpeed = Math.max(0.95, baseSweep * ddaMult);
  const ghostTimeScale = Math.max(0.52, baseGhostScale * ddaMult);
  const focusTriggerSec = lerp(2.35, 1.45, assist);
  const stickyMult = lerp(0.45, 0.34, assist); // 预瞄扫进金玉/猎物时强力磁吸减速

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

function updateDdaAfterDash(state, success, waitDuration) {
  const dda = state.dda;
  if (!dda) return;

  if (Number.isFinite(waitDuration) && waitDuration > 0) {
    dda.recentAimTimes.push(Math.min(5.0, waitDuration));
    if (dda.recentAimTimes.length > 4) dda.recentAimTimes.shift();
  }

  if (success) {
    dda.missStreak = 0;
    if (waitDuration > 0 && waitDuration <= 1.25) {
      dda.fastHitStreak += 1;
    } else {
      dda.fastHitStreak = 0;
    }
  } else {
    dda.missStreak += 1;
    dda.fastHitStreak = 0;
  }

  const avgWait =
    dda.recentAimTimes.length > 0
      ? dda.recentAimTimes.reduce((s, v) => s + v, 0) / dda.recentAimTimes.length
      : 0;

  const slowScore = clamp((avgWait - 1.9) / 1.8, 0, 1);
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
  const length = Math.max(trackR * 0.45, 2 * trackR * Math.cos(player.aimOffset));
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

  const rounds = state.collectedCount || 0;
  const minFrac = rounds < 3 ? 0.14 : 0.12;
  const maxFrac = rounds < 3 ? 0.42 : rounds < 6 ? 0.56 : 0.66;

  let best = { x: 0, y: 0 };
  for (let attempt = 0; attempt < 24; attempt++) {
    const r = (minFrac + (maxFrac - minFrac) * Math.sqrt(rng())) * ARENA_RADIUS;
    const a = rng() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    const dPlayer = Math.hypot(x - px, y - py);
    const dPrev = Math.hypot(x - prevX, y - prevY);
    if (dPlayer >= ARENA_RADIUS * 0.6 && dPrev >= ARENA_RADIUS * 0.34) {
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

// 倒叙高潮开场：第 0 秒即有 5 只慢旋开刃红鬼围住中心，方便玩家点第 1 下直接爽爆全屏次元斩！
function createOpeningHookGhosts() {
  const ghosts = [];
  const count = 5;
  const ringR = 112;
  for (let i = 0; i < count; i++) {
    const baseA = (Math.PI * 2 * i) / count - Math.PI * 0.5;
    const pts = [];
    const segs = 16;
    const dur = 3.2;
    for (let j = 0; j <= segs; j++) {
      const t = (dur * j) / segs;
      const a = baseA + (Math.PI * 0.75 * j) / segs;
      const r = i === 0 ? 18 : ringR; // 第 0 只紧贴圆心，确保玩家随手点一下就 100% 引爆全屏次元斩！
      pts.push({
        t,
        x: Math.cos(a) * r,
        y: Math.sin(a) * r,
        state: 'orbit',
      });
    }
    ghosts.push({
      id: 1000 + i,
      bornAt: -5,
      age: 3.0,
      playTime: 0,
      armed: true,
      isOpeningDecoy: true,
      duration: dur,
      points: pts,
      chord: null,
      x: pts[0].x,
      y: pts[0].y,
      state: 'orbit',
      dashing: false,
      trail: [],
    });
  }
  return ghosts;
}

// 首刀全屏清场剥夺后，在远离玩家的反方向安全位缓缓凝形出第 1 只真正红鬼，立刻制造危机感
function spawnPostHookFirstGhost(state) {
  const p = state.player;
  const oppAngle = p.angle + Math.PI;
  const ax = Math.cos(oppAngle) * (TRACK_RADIUS * 0.72);
  const ay = Math.sin(oppAngle) * (TRACK_RADIUS * 0.72);
  const bx = Math.cos(oppAngle + Math.PI * 0.65) * (TRACK_RADIUS * 0.72);
  const by = Math.sin(oppAngle + Math.PI * 0.65) * (TRACK_RADIUS * 0.72);
  const id = state.nextGhostId++;
  const ghost = {
    id,
    bornAt: state.elapsed,
    age: 0,
    playTime: 0,
    armed: false,
    duration: 1.65,
    points: [
      { t: 0, x: ax, y: ay, state: 'orbit' },
      { t: 0.45, x: ax, y: ay, state: 'aim' },
      { t: 1.15, x: bx, y: by, state: 'dash' },
      { t: 1.65, x: bx, y: by, state: 'orbit' },
    ],
    chord: { ax, ay, bx, by },
    x: ax,
    y: ay,
    state: 'orbit',
    dashing: false,
    trail: [],
  };
  state.ghosts.push(ghost);
  state.chordsHistory.push({ id, slain: false, ax, ay, bx, by });
  return ghost;
}

export function createGameState({
  mode = 'endless', // 'endless' | 'daily'
  dateKey = getTodayKey(),
  seed,
  openingHook = true, // 抖音 0.5s 倒叙高潮开场：开局满珠 + 5只围场红鬼，首点即全屏次元斩！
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
    isOpeningHook: Boolean(openingHook),
    justStrippedPower: false, // 首刀全屏爽完刚剥夺剑气，用来给强烈视觉反差提示
    elapsed: 0,
    score: 0,
    collectedCount: 0,
    grazeCount: 0,
    bullseyeCount: 0,
    slayCount: 0,
    overdriveCharge: openingHook ? OVERDRIVE_MAX_CHARGE : 0,
    overdriveReady: Boolean(openingHook),
    focusBulletTime: 0, // 0~1：凝神子弹时间强度（死神贴脸感应 / 久未出刀 / 详情页按住）
    manualFocus: false,
    dda: {
      assist: 0,
      recentAimTimes: [],
      missStreak: 0,
      fastHitStreak: 0,
      lastAimDuration: 0,
    },
    nextGhostId: 1,
    player: {
      mode: 'orbit', // 单拍即斩：'orbit'（自带实时预瞄激光）| 'dash'（一闪拔刀）
      angle: startAngle,
      orbitDir: 1,
      x: startX,
      y: startY,
      aimOffset: 0, // 开局激光正指圆心金玉与红鬼，0.1s 随手点就穿心必杀！
      aimSweepDir: 1,
      aimAge: 0, // 本次在圆壁等待出刀的耗时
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
      dashWasOpeningHook: false,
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
    ghosts: openingHook ? createOpeningHookGhosts() : [],
    chordsHistory: [],
    deathInfo: null,
  };
}

function addOverdriveCharge(state, events, amount = 1) {
  if (state.overdriveReady || state.player.overdriveActive || amount <= 0) return { gained: 0, newCharge: state.overdriveCharge };
  const before = state.overdriveCharge;
  state.overdriveCharge = Math.min(OVERDRIVE_MAX_CHARGE, state.overdriveCharge + amount);
  const gained = state.overdriveCharge - before;
  if (state.overdriveCharge >= OVERDRIVE_MAX_CHARGE) {
    state.overdriveReady = true;
    events.push({ type: 'overdrive_ready' });
  }
  return { gained, newCharge: state.overdriveCharge };
}

/**
 * 单拍即斩入口（One-Tap Instant Slash）：
 * - orbit -> 0 延迟沿当前预瞄激光全速 dash 斩出（满 3 珠则自动炽金无敌斩），返回 'dash'
 * - dash  -> 一击定生死，忽略点击，返回 false
 */
export function triggerTap(state) {
  if (state.phase !== 'playing') return false;
  const p = state.player;

  if (p.mode === 'orbit') {
    const chord = getAimChord(p, TRACK_RADIUS);
    if (state.dda) state.dda.lastAimDuration = p.aimAge;
    state.focusBulletTime = 0;
    state.manualFocus = false;
    state.justStrippedPower = false;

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
    p.dashWasOpeningHook = state.isOpeningHook;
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

function triggerFullClear(state, events, originX, originY, bonusUnit, isPrimarySlay) {
  const p = state.player;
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
    const bonus = bonusUnit * p.dashSlays;
    state.score += bonus;
    totalBonus += bonus;
    targets.push({ id: victim.id, x: victim.x, y: victim.y, bonus });
  }
  state.ghosts.length = 0;
  p.dashFullCleared = true;
  state.recording.collectedThisRound = false;

  if (isPrimarySlay && targets.length > 0) {
    events.push({
      type: 'slay',
      ghostId: targets[0].id,
      x: originX,
      y: originY,
      bonus: totalBonus,
      streak: targets.length,
      fullClear: true,
    });
  }
  events.push({
    type: 'overdrive_full_clear',
    x: originX,
    y: originY,
    targets,
    totalBonus,
    wasOpeningHook: p.dashWasOpeningHook,
  });
}

/**
 * 推进一帧仿真，返回事件数组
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

  // 0. 居合凝神 · 子弹时间（详情页按住 / 危险红鬼贴脸感应 / 久未出刀自动稳住）
  let desiredFocus = 0;
  if (p.mode === 'orbit' && !state.isOpeningHook) {
    if (state.manualFocus) {
      desiredFocus = 1;
    } else {
      if (p.aimAge >= diff.focusTriggerSec) {
        desiredFocus = Math.max(desiredFocus, clamp((p.aimAge - diff.focusTriggerSec) / 0.4, 0, 0.85));
      }
      for (let i = 0; i < state.ghosts.length; i++) {
        const g = state.ghosts[i];
        if (!g.armed || state.overdriveReady) continue;
        const dNear = Math.hypot(g.x - p.x, g.y - p.y);
        if (dNear < 115) {
          desiredFocus = Math.max(desiredFocus, clamp((115 - dNear) / 52, 0.45, 0.92));
        }
      }
    }
    const rate = desiredFocus > state.focusBulletTime ? 7.5 : 4.5;
    state.focusBulletTime += (desiredFocus - state.focusBulletTime) * Math.min(1, rate * safeDt);
  } else {
    state.focusBulletTime = Math.max(0, state.focusBulletTime - safeDt * 12);
  }

  // 1. 推进玩家运动（orbit 自带实时预瞄扫摆；dash 音速拔刀）
  let landedThisStep = false;
  if (p.mode === 'orbit') {
    p.aimAge += safeDt;
    const focusSlow = lerp(1.0, 0.35, state.focusBulletTime);

    // 隐形准星磁吸：当预瞄激光扫中金玉（或暴走状态下扫中任意红鬼）时，同步放缓圆壁滑行与扫摆，手感极稳！
    const curChord = getAimChord(p, TRACK_RADIUS);
    const dTargetLine = distPointToSegment(
      state.target.x,
      state.target.y,
      p.x,
      p.y,
      curChord.endX,
      curChord.endY
    );
    let lockedOnTarget = dTargetLine <= PLAYER_RADIUS + TARGET_RADIUS + 10;
    if (!lockedOnTarget && state.overdriveReady) {
      for (let i = 0; i < state.ghosts.length; i++) {
        const g = state.ghosts[i];
        if (distPointToSegment(g.x, g.y, p.x, p.y, curChord.endX, curChord.endY) <= SLAY_DIST) {
          lockedOnTarget = true;
          break;
        }
      }
    }

    const stickyScale = lockedOnTarget ? diff.stickyMult : 1.0;

    if (state.isOpeningHook) {
      // 倒叙开场首屏：缓慢优雅滑行，激光始终稳稳锁在中心红鬼+金玉上，用户随手一点 100% 炸爆全屏！
      p.angle += p.orbitDir * 0.65 * safeDt;
      p.aimOffset = Math.sin(state.elapsed * 1.4) * 0.08;
    } else {
      p.angle += p.orbitDir * diff.orbitSpeed * focusSlow * (lockedOnTarget ? 0.62 : 1.0) * safeDt;
      p.aimOffset += p.aimSweepDir * diff.sweepSpeed * stickyScale * focusSlow * safeDt;
      if (p.aimOffset >= AIM_MAX_SWEEP) {
        p.aimOffset = AIM_MAX_SWEEP;
        p.aimSweepDir = -1;
      } else if (p.aimOffset <= -AIM_MAX_SWEEP) {
        p.aimOffset = -AIM_MAX_SWEEP;
        p.aimSweepDir = 1;
      }
    }
    p.x = Math.cos(p.angle) * TRACK_RADIUS;
    p.y = Math.sin(p.angle) * TRACK_RADIUS;
  } else {
    const spd = p.overdriveActive ? DASH_SPEED * 1.18 : DASH_SPEED;
    p.dashTraveled += spd * safeDt;
    if (p.dashTraveled >= p.dashDist) {
      p.x = p.dashEndX;
      p.y = p.dashEndY;
      p.angle = p.dashEndAngle;
      p.mode = 'orbit';
      p.orbitDir = -p.orbitDir;
      p.aimAge = 0;
      // 落地后把预瞄线微偏，避免落地瞬间卡死在同一条旧弦
      p.aimOffset = clamp(-p.aimOffset * 0.45, -AIM_MAX_SWEEP * 0.5, AIM_MAX_SWEEP * 0.5);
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

  // 2. 连续检测：劈碎金玉（非倒叙开场首刀才计入正式回合数，让玩家清完开局 5 鬼后正式从 0/3 封印起冲！）
  const dTarget = distPointToSegment(
    state.target.x,
    state.target.y,
    prevX,
    prevY,
    p.x,
    p.y
  );
  if (dTarget <= PLAYER_RADIUS + TARGET_RADIUS + 5) {
    const tx = state.target.x;
    const ty = state.target.y;
    const chordDist =
      p.mode === 'dash' || landedThisStep
        ? distPointToSegment(tx, ty, p.dashStartX, p.dashStartY, p.dashEndX, p.dashEndY)
        : dTarget;
    const bullseye = (p.mode === 'dash' || landedThisStep) && chordDist <= BULLSEYE_DIST;

    if (!p.dashWasOpeningHook) {
      state.collectedCount += 1;
      if (bullseye) state.bullseyeCount += 1;
      const chargeRes = addOverdriveCharge(state, events, 1);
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
        chargeGain: chargeRes.gained,
        chargeSlot: chargeRes.newCharge,
        comboIndex: state.collectedCount,
        brokeSeal: state.collectedCount <= 3 ? state.collectedCount : 0,
      });
    } else {
      // 倒叙开场首刀吃金玉：加炫酷底分，但不算正式 3 回合
      state.score += 300;
      events.push({
        type: 'collect',
        x: tx,
        y: ty,
        gain: 300,
        bullseye: true,
        chargeGain: 0,
        chargeSlot: 0,
        comboIndex: 0,
        brokeSeal: 0,
        wasOpeningHook: true,
      });
    }
    state.target = spawnNextTarget(state);
  }

  // 3. 推进所有红鬼 & 检测无敌全屏清场 / 致命碰撞 / 极限擦弹
  const focusGhostScale = lerp(1.0, 0.28, state.focusBulletTime);
  const effectiveGhostDt = safeDt * (state.isOpeningHook ? 0.45 : diff.ghostTimeScale) * focusGhostScale;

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

    // 无敌暴走状态：只要斩中任意一颗红鬼，立刻引爆维吉尔全屏次元乱斩清光全场！
    if (wasOverdriveDash) {
      if (dGhost <= SLAY_DIST) {
        triggerFullClear(state, events, g.x, g.y, 400, true);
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
      const chargeRes = addOverdriveCharge(state, events, 1);
      const grazeBonus = 60 * p.dashGrazes;
      state.score += grazeBonus;
      const ageSec = Math.max(1, Math.round(state.elapsed - g.bornAt));
      events.push({
        type: 'graze',
        ghostId: g.id,
        ageSec,
        streak: p.dashGrazes,
        bonus: grazeBonus,
        chargeGain: chargeRes.gained,
        chargeSlot: chargeRes.newCharge,
        x: (p.x + g.x) * 0.5,
        y: (p.y + g.y) * 0.5,
        px: p.x,
        py: p.y,
        gx: g.x,
        gy: g.y,
      });
    }
  }

  // 4. 撞壁结算
  if (landedThisStep) {
    // 若为无敌斩且落点 220px 金环内命中红鬼（或倒叙首刀保底清场），链式清光全屏！
    if (wasOverdriveDash && state.ghosts.length > 0) {
      const hitInRing =
        p.dashWasOpeningHook ||
        state.ghosts.some((g) => Math.hypot(g.x - p.x, g.y - p.y) <= OVERDRIVE_SHOCKWAVE_RADIUS);
      if (hitInRing) {
        triggerFullClear(state, events, p.x, p.y, 350, false);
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

    // 倒叙开场首刀结束：瞬间剥夺无敌剑气 + 刷出第 1 只真正索命红鬼，完成“先给高潮再卖危机”的戏剧反转！
    if (p.dashWasOpeningHook) {
      state.isOpeningHook = false;
      state.justStrippedPower = true;
      p.dashWasOpeningHook = false;
      rec.collectedThisRound = false;
      rec.points = [{ t: 0, x: p.x, y: p.y, state: 'orbit' }];
      rec.clock = 0;
      const firstRealGhost = spawnPostHookFirstGhost(state);
      events.push({ type: 'opening_power_stripped', ghostId: firstRealGhost.id, x: firstRealGhost.x, y: firstRealGhost.y });
      events.push({ type: 'wall', x: p.x, y: p.y });
      return events;
    }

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
