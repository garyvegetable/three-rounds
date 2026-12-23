// 《三回合》纯规则与几何物理引擎（拔刀两拍 + 斩影暴走反杀 + 每日同序种子，零 DOM 依赖）

export const ARENA_RADIUS = 264;
export const PLAYER_RADIUS = 13;
export const GHOST_RADIUS = 11;
export const TARGET_RADIUS = 18;
export const TRACK_RADIUS = ARENA_RADIUS - PLAYER_RADIUS;

export const ORBIT_ANGULAR_SPEED = 1.85; // rad/s，贴壁滑行速度
export const AIM_MAX_SWEEP = 1.15; // rad（约 ±65.9°），覆盖全场 97% 有效区域
export const AIM_SWEEP_SPEED = 2.45; // rad/s，拔刀扫线速度
export const DASH_SPEED = 1040; // px/s，凌厉斩出速度

export const GHOST_WARMUP_SEC = 0.85; // 残影出生预警期，绝不贴脸秒杀
export const GHOST_ARM_SAFE_DIST = 48; // 解除预警时的最小安全间距
export const MAX_PRE_DASH_RECORD_SEC = 1.45; // 发呆截断上限，保持残影周期紧凑凶猛

export const HIT_DIST = PLAYER_RADIUS + GHOST_RADIUS - 4; // 4px 宽容度，绝不冤死
export const GRAZE_DIST = HIT_DIST + 38; // 极限擦弹判定环
export const SLAY_DIST = PLAYER_RADIUS + GHOST_RADIUS + 10; // 暴走斩影宽容斩杀半径
export const BULLSEYE_DIST = 10; // 激光穿心暴击距离阈值
export const OVERDRIVE_MAX_CHARGE = 3; // 3 次穿心或擦弹充能满格，触发斩影暴走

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

  let best = { x: 0, y: 0 };
  for (let attempt = 0; attempt < 24; attempt++) {
    const r = (0.14 + 0.56 * Math.sqrt(rng())) * ARENA_RADIUS;
    const a = rng() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    const dPlayer = Math.hypot(x - px, y - py);
    const dPrev = Math.hypot(x - prevX, y - prevY);
    if (dPlayer >= ARENA_RADIUS * 0.65 && dPrev >= ARENA_RADIUS * 0.35) {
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

function addOverdriveCharge(state, events) {
  if (state.overdriveReady || state.player.overdriveActive) return;
  state.overdriveCharge = Math.min(OVERDRIVE_MAX_CHARGE, state.overdriveCharge + 1);
  if (state.overdriveCharge >= OVERDRIVE_MAX_CHARGE) {
    state.overdriveReady = true;
    events.push({ type: 'overdrive_ready' });
  }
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

  // 1. 推进玩家运动
  let landedThisStep = false;
  if (p.mode === 'orbit') {
    const speedScale = 1 + Math.min(0.32, state.ghosts.length * 0.014);
    p.angle += p.orbitDir * ORBIT_ANGULAR_SPEED * speedScale * safeDt;
    p.x = Math.cos(p.angle) * TRACK_RADIUS;
    p.y = Math.sin(p.angle) * TRACK_RADIUS;
  } else if (p.mode === 'aim') {
    p.aimAge += safeDt;
    const sweepScale = 1 + Math.min(0.28, state.ghosts.length * 0.012);
    p.aimOffset += p.aimSweepDir * AIM_SWEEP_SPEED * sweepScale * safeDt;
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
      addOverdriveCharge(state, events);
    }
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
      comboIndex: state.collectedCount,
    });
    state.target = spawnNextTarget(state);
  }

  // 3. 推进所有影子 & 检测暴走斩杀 / 碰撞 / 擦弹
  for (let i = state.ghosts.length - 1; i >= 0; i--) {
    const g = state.ghosts[i];
    g.age += safeDt;
    const pos = sampleGhostPosition(g, g.age);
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

    // 暴走斩影状态：无敌，撞到的影子直接斩碎清场
    if (wasOverdriveDash) {
      if (dGhost <= SLAY_DIST) {
        state.ghosts.splice(i, 1);
        const hist = state.chordsHistory.find((c) => c.id === g.id);
        if (hist) hist.slain = true;
        state.slayCount += 1;
        p.dashSlays += 1;
        const bonus = 400 * p.dashSlays;
        state.score += bonus;
        events.push({
          type: 'slay',
          ghostId: g.id,
          x: g.x,
          y: g.y,
          bonus,
          streak: p.dashSlays,
        });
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
      addOverdriveCharge(state, events);
      const grazeBonus = 50 * p.dashGrazes;
      state.score += grazeBonus;
      const ageSec = Math.max(1, Math.round(state.elapsed - g.bornAt));
      events.push({
        type: 'graze',
        ghostId: g.id,
        ageSec,
        streak: p.dashGrazes,
        bonus: grazeBonus,
        x: (p.x + g.x) * 0.5,
        y: (p.y + g.y) * 0.5,
        px: p.x,
        py: p.y,
        gx: g.x,
        gy: g.y,
      });
    }
  }

  // 4. 撞壁结算：解除暴走态 + 若本刀吃到了金核则封存为新影子
  if (landedThisStep) {
    p.overdriveActive = false;
    events.push({ type: 'wall', x: p.x, y: p.y });
    if (rec.collectedThisRound) {
      const ghost = commitGhost(state);
      if (ghost) {
        events.push({ type: 'ghost_spawn', ghostId: ghost.id, x: ghost.x, y: ghost.y });
      }
    }
  }

  return events;
}
