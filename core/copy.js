// 《三回合》反派口吻文案模块（回合 + 影子 + 斩影暴走）

export function getRoundTaunt(rounds) {
  if (rounds <= 0) return '三回合。活下来再跟我说话。';
  if (rounds === 1) return '才一回合。';
  if (rounds === 2) return '手稳点，别现在就死。';
  if (rounds === 3) return '哦？活下来了。';
  if (rounds === 4) return '你刚才那刀，把路堵死了。';
  if (rounds <= 6) return '有点意思。继续。';
  if (rounds <= 9) return '还活着？看你能撑几回合。';
  if (rounds <= 13) return '……你平时就这么疯？';
  if (rounds <= 19) return '行，刚才算我小看你了。';
  return '怪物。';
}

export function getGuideHint(collectedCount, playerMode) {
  if (collectedCount === 0) {
    return playerMode === 'aim' ? '扫到金核，再点。' : '点一下，定身。';
  }
  if (collectedCount === 1) {
    return '红的是你的影子，撞上就死。';
  }
  return '';
}

const BULLSEYE_LINES = ['准。', '蒙的？', '正中。'];
const GRAZE_SINGLE_LINES = ['命真大。', '就差一点。'];

export function getBullseyeFloater(comboIndex, gain) {
  const tag = BULLSEYE_LINES[Math.abs(comboIndex) % BULLSEYE_LINES.length];
  return `${tag} +${gain}`;
}

export function getGrazeFloater(streak, totalGrazes) {
  if (streak >= 3) return `疯子 ×${streak}`;
  if (streak === 2) return '真不怕死？';
  return GRAZE_SINGLE_LINES[Math.abs(totalGrazes) % GRAZE_SINGLE_LINES.length];
}

export function getOverdriveReadyText() {
  return '无敌就绪！斩一清全屏！';
}

export function getSlayFloater(streak, bonus) {
  if (streak >= 2) return `连斩 ×${streak}!`;
  return `斩碎！+${bonus}`;
}

export function getFullClearFloater(count) {
  if (count >= 6) return `万影斩灭 ×${count}!!`;
  if (count >= 3) return `全屏斩尽 ×${count}!!`;
  if (count === 2) return '全屏双斩清场!!';
  return '一闪清场!!';
}

export function getShockwaveFloater(count) {
  if (count >= 4) return `金环清屏 ×${count}!!`;
  if (count >= 2) return `金环清场 ×${count}!`;
  return '金环震碎！';
}

export function getDeathTaunt(deathInfo) {
  const n = deathInfo.totalGhosts || 0;
  const sec = deathInfo.ageSec || 1;
  const pick = (arr) => arr[(n + sec + (deathInfo.killerId || 0)) % arr.length];

  if (n <= 2) {
    return pick([
      '我说三回合，你还真不过三回合。',
      '连自己的影子都躲不过，算了吧。',
    ]);
  }
  if (sec <= 2) {
    return `${sec}秒前刚出的手，撞死在自己影子上。`;
  }
  if (n <= 5) {
    return pick([
      '刚才那刀挺帅，可惜影子没放过你。',
      '撑过三个又怎样，还不是撞死了。',
    ]);
  }
  if (n <= 9) {
    return pick([
      '差一点我就高看你一眼了。',
      '躲这么久，最后还是撞死在影子上。',
    ]);
  }
  if (n <= 15) {
    return pick([
      '行，算你狠。换别人早死八回了。',
      `撑了${n}回合，够吹一阵了。`,
    ]);
  }
  return '服了。这么多影子都按不住你。';
}

export function getRestartLabel(rounds) {
  if (rounds <= 2) return '不服？再来。';
  if (rounds <= 9) return '再来一把。';
  return '继续，看你能撑几回合。';
}
