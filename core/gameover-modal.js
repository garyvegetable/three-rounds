// 战败居中结算面板（WebGL2 HUD 层与 Canvas 2D 降级层共用，保证双端 100% 一致）

import {
  getUiText,
  getRankBadge,
  getDeathTaunt,
  getRestartLabel,
} from './copy.js';

const FONT = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
export const GAMEOVER_RESTART_DELAY = 0.65;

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

function easeOutBack(t) {
  const c1 = 1.45;
  const c3 = c1 + 1;
  const u = Math.max(0, Math.min(1, t)) - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function drawFittedText(ctx, text, x, y, maxWidth) {
  const w = ctx.measureText(text).width;
  if (w > maxWidth && maxWidth > 10) {
    ctx.save();
    ctx.translate(x, y);
    const s = maxWidth / w;
    ctx.scale(s, s);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  } else {
    ctx.fillText(text, x, y);
  }
}

export function drawGameOverModal(ctx, layout, state, fx, bestRounds, archive, designW, designH) {
  const d = state.deathInfo;
  if (!d) return;

  const age = fx.deathAge || 0;
  // 0.00~0.12s 保留致命一击定格冲击；0.12s 起压幕与结算卡丝滑浮现
  const backdropT = clamp01((age - 0.1) / 0.28);
  const cardT = clamp01((age - 0.14) / 0.26);
  const ctaReady = age >= GAMEOVER_RESTART_DELAY;
  const ctaT = ctaReady ? clamp01((age - GAMEOVER_RESTART_DELAY) / 0.2) : 0;

  const cx = layout.arenaCx;
  const cardW = Math.min(604, layout.w - 44);
  const cardH = 516;
  const minCy = (layout.hudTop || 80) + 96 + cardH * 0.5;
  const maxCy = designH - 210 - cardH * 0.5;
  const cardCy = Math.max(minCy, Math.min(maxCy, layout.arenaCy - 36));
  const cardX = cx - cardW * 0.5;
  const cardY = cardCy - cardH * 0.5;

  // 1. 全屏微暗压幕 + 中心绯红能量晕染（隐约保留背后致命红线）
  if (backdropT > 0) {
    ctx.save();
    ctx.fillStyle = `rgba(4, 6, 14, ${(0.72 * backdropT).toFixed(3)})`;
    ctx.fillRect(0, 0, designW, designH);

    const glow = ctx.createRadialGradient(cx, cardCy, 30, cx, cardCy, cardW * 0.85);
    glow.addColorStop(0, `rgba(255, 31, 90, ${(0.18 * backdropT).toFixed(3)})`);
    glow.addColorStop(0.55, `rgba(255, 110, 40, ${(0.06 * backdropT).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, designW, designH);
    ctx.restore();
  }

  if (cardT <= 0.001) return;

  const rounds = d.totalGhosts || 0;
  const recordVal =
    d.mode === 'daily'
      ? Math.max(rounds, archive ? archive.dailyBestRounds || 0 : 0)
      : Math.max(rounds, bestRounds || 0);
  const isNewBest = rounds > 0 && rounds >= recordVal;

  // 2. 居中暗黑赛博战报卡片
  const scale = 0.88 + 0.12 * easeOutBack(cardT);
  ctx.save();
  ctx.globalAlpha = clamp01(cardT * 1.4);
  ctx.translate(cx, cardCy);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -cardCy);

  // 外阴影
  ctx.fillStyle = 'rgba(2, 3, 10, 0.72)';
  traceRoundedRect(ctx, cardX + 6, cardY + 12, cardW, cardH, 26);
  ctx.fill();

  // 深空玻璃底色
  const bgGrad = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
  bgGrad.addColorStop(0, 'rgba(18, 24, 46, 0.95)');
  bgGrad.addColorStop(0.55, 'rgba(11, 15, 32, 0.96)');
  bgGrad.addColorStop(1, 'rgba(7, 10, 22, 0.97)');
  ctx.fillStyle = bgGrad;
  traceRoundedRect(ctx, cardX, cardY, cardW, cardH, 26);
  ctx.fill();

  // 卡片渐变光边
  const borderGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
  borderGrad.addColorStop(0, 'rgba(255, 62, 112, 0.82)');
  borderGrad.addColorStop(0.5, 'rgba(255, 205, 86, 0.42)');
  borderGrad.addColorStop(1, 'rgba(84, 228, 255, 0.48)');
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // 顶部中央炽焰能量装饰条
  const barW = 168;
  const topBarGrad = ctx.createLinearGradient(cx - barW * 0.5, cardY, cx + barW * 0.5, cardY);
  topBarGrad.addColorStop(0, 'rgba(255, 31, 90, 0)');
  topBarGrad.addColorStop(0.3, '#ff235d');
  topBarGrad.addColorStop(0.7, '#ffd23f');
  topBarGrad.addColorStop(1, 'rgba(255, 210, 63, 0)');
  ctx.fillStyle = topBarGrad;
  ctx.fillRect(cx - barW * 0.5, cardY, barW, 5);

  // 四角极简赛博微折角
  const cornerLen = 18;
  const pad = 12;
  ctx.strokeStyle = 'rgba(255, 214, 96, 0.65)';
  ctx.lineWidth = 2.5;
  const corners = [
    [cardX + pad, cardY + pad, 1, 1],
    [cardX + cardW - pad, cardY + pad, -1, 1],
    [cardX + pad, cardY + cardH - pad, 1, -1],
    [cardX + cardW - pad, cardY + cardH - pad, -1, -1],
  ];
  for (const [qx, qy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(qx, qy + dy * cornerLen);
    ctx.lineTo(qx, qy);
    ctx.lineTo(qx + dx * cornerLen, qy);
    ctx.stroke();
  }

  // 2.1 眉标：本局结算
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 20px ${FONT}`;
  ctx.fillStyle = 'rgba(176, 206, 248, 0.72)';
  ctx.fillText(`—  ${getUiText('gameoverHeader')}  —`, cx, cardY + 42);

  // 破纪录金徽章（右上）
  if (isNewBest) {
    ctx.save();
    ctx.translate(cardX + cardW - 76, cardY + 42);
    ctx.rotate(0.06);
    ctx.fillStyle = '#ffb81c';
    traceRoundedRect(ctx, -56, -16, 112, 32, 10);
    ctx.fill();
    ctx.font = `900 18px ${FONT}`;
    ctx.fillStyle = '#090b16';
    ctx.fillText(getUiText('gameoverNewBest'), 0, 1);
    ctx.restore();
  }

  // 2.2 视觉核心：超大回合数 + 单位
  const numY = cardY + 130;
  ctx.save();
  ctx.font = `italic 900 112px ${FONT}`;
  const numStr = `${rounds}`;
  const numW = ctx.measureText(numStr).width;
  ctx.font = `800 26px ${FONT}`;
  const unitStr = getUiText('gameoverRoundsUnit');
  const unitW = ctx.measureText(unitStr).width;
  const totalW = numW + 14 + unitW;
  const numX = cx - totalW * 0.5 + numW * 0.5;
  const unitX = cx - totalW * 0.5 + numW + 14 + unitW * 0.5;

  // 数字阴影 + 渐变填充
  ctx.font = `italic 900 112px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.fillText(numStr, numX + 4, numY + 6);

  const numGrad = ctx.createLinearGradient(0, numY - 52, 0, numY + 52);
  if (rounds >= 3) {
    numGrad.addColorStop(0, '#ffffff');
    numGrad.addColorStop(0.55, '#ffe878');
    numGrad.addColorStop(1, '#ff9838');
  } else {
    numGrad.addColorStop(0, '#ffffff');
    numGrad.addColorStop(0.6, '#ffd2de');
    numGrad.addColorStop(1, '#ff477a');
  }
  ctx.fillStyle = numGrad;
  ctx.fillText(numStr, numX, numY);

  ctx.font = `800 26px ${FONT}`;
  ctx.fillStyle = 'rgba(255, 224, 130, 0.88)';
  ctx.fillText(unitStr, unitX, numY + 26);
  ctx.restore();

  // 2.3 段位称号胶囊
  const badgeY = cardY + 214;
  const badgeText = getRankBadge(rounds);
  ctx.font = `900 23px ${FONT}`;
  const badgeRawW = ctx.measureText(badgeText).width;
  const pillW = Math.min(cardW - 56, badgeRawW + 44);
  const pillH = 42;
  ctx.fillStyle = 'rgba(255, 200, 64, 0.13)';
  ctx.strokeStyle = 'rgba(255, 212, 92, 0.45)';
  ctx.lineWidth = 1.8;
  traceRoundedRect(ctx, cx - pillW * 0.5, badgeY - pillH * 0.5, pillW, pillH, 21);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffe680';
  drawFittedText(ctx, badgeText, cx, badgeY + 1, pillW - 24);

  // 2.4 反派挑衅金句
  const tauntY = cardY + 278;
  ctx.font = `italic 800 26px ${FONT}`;
  ctx.fillStyle = '#f2f6ff';
  drawFittedText(ctx, `“${getDeathTaunt(d)}”`, cx, tauntY, cardW - 52);

  // 分隔细线
  const divY = cardY + 314;
  const divGrad = ctx.createLinearGradient(cardX + 36, divY, cardX + cardW - 36, divY);
  divGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  divGrad.addColorStop(0.5, 'rgba(160, 195, 255, 0.25)');
  divGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = divGrad;
  ctx.fillRect(cardX + 36, divY, cardW - 72, 1.5);

  // 2.5 3 列战绩格（得分 / 斩灭 / 擦弹）
  const stats = [
    { label: getUiText('gameoverScore'), value: `${d.score || 0}`, color: '#ffffff' },
    { label: getUiText('gameoverSlays'), value: `${d.slayCount || 0}`, color: '#ffe268' },
    { label: getUiText('gameoverGraze'), value: `${d.grazeCount || 0}`, color: '#6ff7ff' },
  ];
  const gridPad = 30;
  const gap = 14;
  const cellW = (cardW - gridPad * 2 - gap * 2) / 3;
  const cellH = 98;
  const cellY = cardY + 338;

  for (let i = 0; i < stats.length; i++) {
    const sx = cardX + gridPad + i * (cellW + gap);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.strokeStyle = 'rgba(145, 182, 245, 0.18)';
    ctx.lineWidth = 1.5;
    traceRoundedRect(ctx, sx, cellY, cellW, cellH, 16);
    ctx.fill();
    ctx.stroke();

    const scx = sx + cellW * 0.5;
    ctx.font = `900 36px ${FONT}`;
    ctx.fillStyle = stats[i].color;
    drawFittedText(ctx, stats[i].value, scx, cellY + 38, cellW - 18);

    ctx.font = `700 18px ${FONT}`;
    ctx.fillStyle = 'rgba(182, 206, 242, 0.68)';
    ctx.fillText(stats[i].label, scx, cellY + 75);
  }

  // 2.6 底部纪录对照行
  const bestLabel =
    d.mode === 'daily' ? getUiText('gameoverDailyBestLabel') : getUiText('gameoverBestLabel');
  ctx.font = `700 20px ${FONT}`;
  ctx.fillStyle = isNewBest ? '#ffe680' : 'rgba(186, 210, 245, 0.72)';
  ctx.fillText(`${bestLabel}  ·  ${recordVal} ${getUiText('gameoverRoundsUnit')}`, cx, cardY + 476);

  ctx.restore();

  // 3. 底部「点击任意处 · 再来一局」CTA（0.65s 防误触保护结束后显现）
  if (ctaReady && ctaT > 0.001) {
    const btnAge = age - GAMEOVER_RESTART_DELAY;
    const pulse = 1 + 0.028 * Math.sin(btnAge * 5.8);
    const ctaY = Math.min(designH - 134, cardY + cardH + 74);
    const btnW = Math.min(460, cardW - 24);
    const btnH = 74;

    ctx.save();
    ctx.globalAlpha = ctaT;
    ctx.translate(cx, ctaY);
    ctx.scale(pulse * (0.92 + 0.08 * ctaT), pulse * (0.92 + 0.08 * ctaT));

    // 外辉光
    ctx.fillStyle = 'rgba(255, 31, 90, 0.28)';
    traceRoundedRect(ctx, -btnW * 0.5 - 6, -btnH * 0.5 - 5, btnW + 12, btnH + 10, 22);
    ctx.fill();

    // 主按钮红金渐变
    const btnGrad = ctx.createLinearGradient(-btnW * 0.5, 0, btnW * 0.5, 0);
    btnGrad.addColorStop(0, '#ff1f5a');
    btnGrad.addColorStop(0.55, '#ff3a54');
    btnGrad.addColorStop(1, '#ff7324');
    ctx.fillStyle = btnGrad;
    traceRoundedRect(ctx, -btnW * 0.5, -btnH * 0.5, btnW, btnH, 18);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 245, 200, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.font = `italic 900 32px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#05060c';
    drawFittedText(ctx, getRestartLabel(rounds), 2, 3, btnW - 44);
    ctx.fillStyle = '#ffffff';
    drawFittedText(ctx, getRestartLabel(rounds), 0, 1, btnW - 44);
    ctx.restore();

    // 按钮下方清晰呼吸提示：「点击屏幕任意位置 · 立即重开」
    ctx.save();
    const hintAlpha = ctaT * (0.68 + 0.32 * (0.5 + 0.5 * Math.sin(btnAge * 4.2)));
    ctx.globalAlpha = hintAlpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 22px ${FONT}`;
    ctx.fillStyle = '#d6ecff';
    ctx.fillText(getUiText('gameoverTapAnywhere'), cx, ctaY + 62);
    ctx.restore();
  }
}
