// 脏检查离屏 HUD 层 + 启动一次性预烘焙巨型日漫拟声词印章图集
// 目标：常规战斗 95%+ 帧 0 次 measureText / strokeText / 2D 重绘 / 纹理上传

import { OVERDRIVE_MAX_CHARGE } from './engine.js';
import {
  getRoundTaunt,
  getGuideHint,
  getDeathTaunt,
  getRestartLabel,
  getRankBadge,
} from './copy.js';
import { DESIGN_W, DESIGN_H } from './renderer.js';

const FONT = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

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

// 兼容所有移动宿主画布的圆角矩形路径（不依赖 ctx.roundRect）
function traceRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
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

function drawThreeSealsHud(ctx, cx, y, rounds, isOverdrive, isOpeningHook) {
  if (rounds >= 3) {
    ctx.save();
    ctx.translate(cx, y + 6);
    ctx.rotate(-0.04);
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
    const box = broken ? 62 : isNext ? 60 : 54;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(broken ? -0.07 : 0);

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

function drawDetailModeBar(ctx, layout, state, archive) {
  if (!layout.isDetail || !layout.endlessBtn || !layout.dailyBtn) return;

  const drawPill = (rect, label, active, accent) => {
    ctx.save();
    ctx.fillStyle = active ? accent : 'rgba(24, 30, 56, 0.85)';
    ctx.strokeStyle = active ? '#ffffff' : 'rgba(130, 175, 255, 0.35)';
    ctx.lineWidth = active ? 3 : 2;
    traceRoundedRect(ctx, rect.x, rect.y, rect.w, rect.h, 16);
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

// 预烘焙 5 大巨型日漫拟声词印章（1024×512 高清 2× 离屏图集，永不重光栅化）
export const KANJI_ATLAS_DEFS = [
  { text: '斬!!', color: '#fff9c4', accent: '#ff8a00' },
  { text: '閃!!', color: '#fff9cc', accent: '#ff1f5a' },
  { text: '危!!', color: '#ffffff', accent: '#ff1755' },
  { text: '破!!', color: '#fff7b0', accent: '#ff1f5a' },
  { text: '絕!!', color: '#ffffff', accent: '#ff1755' },
];

export function createKanjiAtlas() {
  const cols = 3;
  const rows = 2;
  const w = 1024;
  const h = 512;
  const cellW = w / cols;
  const cellH = h / rows;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const uvMap = new Map();

  for (let i = 0; i < KANJI_ATLAS_DEFS.length; i++) {
    const def = KANJI_ATLAS_DEFS[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = col * cellW + cellW * 0.5;
    const cy = row * cellH + cellH * 0.5;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.font = `italic 900 132px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'miter';
    ctx.miterLimit = 3;

    ctx.fillStyle = '#05060c';
    ctx.fillText(def.text, 9, 11);
    ctx.strokeStyle = def.accent;
    ctx.lineWidth = 22;
    ctx.strokeText(def.text, 0, 0);
    ctx.strokeStyle = '#05060c';
    ctx.lineWidth = 10;
    ctx.strokeText(def.text, 0, 0);
    ctx.fillStyle = def.color;
    ctx.fillText(def.text, 0, 0);
    ctx.restore();

    uvMap.set(def.text, {
      u0: col / cols,
      v0: row / rows,
      u1: (col + 1) / cols,
      v1: (row + 1) / rows,
      aspect: cellW / cellH,
    });
  }

  return { canvas, width: w, height: h, uvMap };
}

export function buildHudDirtyKey(state, fx, layout, opts) {
  const isDead = state.phase === 'gameover';
  const isOverdrive = state.overdriveReady || state.player.overdriveActive;
  const focusAmt = Math.max(state.focusBulletTime || 0, opts.bulletTime ? 1 : 0);
  const bulletTime = focusAmt > 0.18;
  const dailyBest = opts.archive ? opts.archive.dailyBestRounds || 0 : 0;

  // 仅在短时弹入动画、死亡动画或有动态砸屏字/飘字时按步长脏更新；平时完全静态 0 重绘！
  const tauntPopBucket = fx.tauntPopAge < 0.25 ? Math.floor(fx.tauntPopAge * 45) : 99;
  const deathBucket = isDead
    ? fx.deathAge < 0.72
      ? Math.floor(fx.deathAge * 45)
      : 100 + Math.floor((fx.deathAge * 12) % 24)
    : -1;
  const dynKey =
    fx.mangaSlams.length > 0 || fx.floaters.length > 0
      ? `d:${fx.mangaSlams.map((m) => `${m.text}@${(m.age * 45) | 0}`).join(',')}|${fx.floaters.map((f) => `${f.text}@${(f.age * 35) | 0}`).join(',')}`
      : '';

  return [
    state.phase,
    state.mode,
    state.collectedCount,
    state.score,
    state.slayCount,
    state.grazeCount,
    state.overdriveCharge,
    isOverdrive ? 1 : 0,
    state.isOpeningHook ? 1 : 0,
    state.justStrippedPower ? 1 : 0,
    bulletTime ? 1 : 0,
    opts.bestRounds || 0,
    dailyBest,
    layout.isDetail ? 1 : 0,
    Math.round(layout.arenaCx),
    Math.round(layout.hudTop),
    Math.round(layout.slamY),
    tauntPopBucket,
    deathBucket,
    dynKey,
  ].join('|');
}

export function createHudLayer() {
  const canvas = document.createElement('canvas');
  canvas.width = DESIGN_W;
  canvas.height = DESIGN_H;
  const ctx = canvas.getContext('2d');
  let lastKey = '';
  let redrawCount = 0;

  function sync(state, fx, layout, opts = {}) {
    const isDead = state.phase === 'gameover';
    const isOverdrive = state.overdriveReady || state.player.overdriveActive;
    const rounds = state.collectedCount;
    if (!isDead) {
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
    }

    const key = buildHudDirtyKey(state, fx, layout, opts);
    if (key === lastKey) return false;
    lastKey = key;
    redrawCount += 1;

    ctx.clearRect(0, 0, DESIGN_W, DESIGN_H);

    const bestRounds = opts.bestRounds || 0;
    const archive = opts.archive || null;
    const focusAmt = Math.max(state.focusBulletTime || 0, opts.bulletTime ? 1 : 0);
    const bulletTime = focusAmt > 0.18;
    const cx = layout.arenaCx;
    const maxBannerW = Math.max(260, layout.w - 36);

    drawDetailModeBar(ctx, layout, state, archive);

    if (!isDead) {
      const taunt = fx.lastTauntText;
      drawThreeSealsHud(ctx, cx, layout.hudTop + 44, rounds, isOverdrive, state.isOpeningHook);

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

      const barY = layout.gemBarY;
      const filledCount = isOverdrive ? OVERDRIVE_MAX_CHARGE : state.overdriveCharge;
      const labelText = isOverdrive ? '无敌已满 · 斩红鬼清全屏' : '集满 3 珠 · 无敌清全屏';

      for (let i = 0; i < OVERDRIVE_MAX_CHARGE; i++) {
        const pos = layout.gemPositions[i];
        const lit = i < filledCount;
        const r = isOverdrive ? 12.5 : lit ? 11.5 : 9;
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
        drawMangaBannerText(ctx, hint, cx, layout.slamY, {
          size: state.isOpeningHook ? 40 : 34,
          color: state.isOpeningHook ? '#fff8b0' : '#ffffff',
          accent: state.isOpeningHook ? '#e68a00' : '#ff235d',
          angle: -0.028,
          alpha: 1,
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
      const d = state.deathInfo;
      const taunt = getDeathTaunt(d);
      const slamS = mangaSlamScale(fx.deathAge, 2.35);
      const slamJ = fx.deathAge < 0.22 ? 8 * (1 - fx.deathAge / 0.22) : 0;

      const splitIdx = taunt.search(/[，。！？]/);
      const hasTwoLines = splitIdx > 0 && splitIdx < taunt.length - 1;
      if (hasTwoLines) {
        drawMangaBannerText(ctx, taunt.slice(0, splitIdx + 1), cx - 12, layout.hudTop + 44, {
          size: 46,
          color: '#ffffff',
          accent: '#ff1f5a',
          angle: -0.05,
          scale: slamS,
          jitter: slamJ,
          withSlashBar: true,
          maxWidth: maxBannerW,
        });
        drawMangaBannerText(ctx, taunt.slice(splitIdx + 1), cx + 12, layout.hudTop + 112, {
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
      ctx.font = `900 25px ${FONT}`;
      ctx.fillStyle = '#ffe878';
      ctx.fillText(getRankBadge(d.totalGhosts), cx, layout.hudTop + 168);

      ctx.font = `700 21px ${FONT}`;
      ctx.fillStyle = '#f2f7ff';
      const recordLabel =
        d.mode === 'daily'
          ? `今日最高 ${archive ? archive.dailyBestRounds : bestRounds} 回`
          : `历史最高 ${bestRounds} 回`;
      ctx.fillText(
        `得分 ${d.score}  ·  斩鬼 ${d.slayCount || 0}  ·  擦弹 ${d.grazeCount}  ·  ${recordLabel}`,
        cx,
        layout.hudTop + 204
      );

      if (fx.deathAge >= 0.35) {
        const btnAge = fx.deathAge - 0.35;
        const pulse = 1 + 0.04 * Math.sin(btnAge * 6.5);
        drawMangaBannerText(ctx, getRestartLabel(d.totalGhosts), cx, layout.slamY, {
          size: 40,
          color: '#ffffff',
          accent: '#ff235d',
          angle: -0.025,
          scale: mangaSlamScale(btnAge, 1.6) * pulse,
          withSlashBar: true,
          maxWidth: Math.min(460, maxBannerW),
        });
      }
      ctx.restore();
    }

    // 飘字（仅当存在时绘制）
    if (fx.floaters.length > 0) {
      for (const f of fx.floaters) {
        const k = f.age / f.dur;
        const sx = layout.arenaCx + f.x * layout.arenaScale;
        const sy = layout.arenaCy + f.y * layout.arenaScale;
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - Math.pow(k, 1.8));
        ctx.font = `italic 900 ${f.size}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#05060c';
        ctx.strokeText(f.text, sx, sy);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, sx, sy);
        ctx.restore();
      }
    }

    // 砸屏大字（仅当存在时绘制）
    if (fx.mangaSlams.length > 0) {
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
    }

    return true;
  }

  return {
    canvas,
    sync,
    invalidate() {
      lastKey = '';
    },
    getRedrawCount() {
      return redrawCount;
    },
  };
}
