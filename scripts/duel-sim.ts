// 일기토 승률 시뮬레이션: npm run sim:duel
// 수동 입력 오차를 정규분포 N(편향, 시그마)로 가정한 몬테카를로. 실제 판정 코드(src/game/duelRules.ts)와 rules.json을 그대로 사용
import { readFileSync } from 'node:fs';
import { duelParams, outcomeOf, simulateManual } from '../src/game/duelRules';
import type { DuelRules } from '../src/types';

const rules = JSON.parse(readFileSync('public/data/rules.json', 'utf8')).duel as DuelRules;
const N = 20000;
// 플레이어 입력 오차 가정(추정): 시그마 = 오차 표준편차, 편향 = 평균적으로 늦게 누르는 정도(ms)
const PLAYERS = [
  { name: '숙련', sigma: 40, bias: 10 },
  { name: '보통', sigma: 60, bias: 20 },
  { name: '초보', sigma: 80, bias: 30 },
];
const MATCHUPS = [
  { hero: '관우', might: 97, leader: '등무', lp: 55 },
  { hero: '유비', might: 75, leader: '등무', lp: 55 },
  { hero: '유비', might: 75, leader: '정원지', lp: 62 },
  { hero: '관우', might: 97, leader: '장보', lp: 72 },
  { hero: '유비', might: 75, leader: '장보', lp: 72 },
];
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
console.log(`퍼펙트창 = ${rules.perfectBase} + ${rules.perfectPerMight}×무력차(보정, 상한 ${rules.mightDiffCap}), 판정 ±절반 · ${N}회`);
console.log('조합 | 보정 | 퍼펙트창 | 자동 | ' + PLAYERS.map((p) => `${p.name}(σ${p.sigma},+${p.bias}) 승/대승`).join(' | '));
const avg: number[] = PLAYERS.map(() => 0);
for (const m of MATCHUPS) {
  const p = duelParams(m.might, m.lp, rules);
  const cells = PLAYERS.map((pl, i) => {
    let win = 0;
    let perfect = 0;
    for (let k = 0; k < N; k++) {
      const o = outcomeOf(simulateManual(p, pl.sigma, pl.bias), p);
      if (o !== 'lose') win++;
      if (o === 'perfect') perfect++;
    }
    avg[i] += win / N / MATCHUPS.length;
    return `${pct(win / N)} / ${pct(perfect / N)}`;
  });
  console.log(`${m.hero}(${m.might}) vs ${m.leader}(${m.lp}) | +${p.diff} | ${Math.round(p.perfectMs)}ms | ${pct(p.autoWin)} | ${cells.join(' | ')}`);
}
console.log('평균 | | | | ' + avg.map(pct).join(' | '));
