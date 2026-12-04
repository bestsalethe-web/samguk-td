// 일기토 판정 규칙(기획안 3-6). Phaser 의존 없음 → 시뮬레이션 스크립트에서도 그대로 사용
import type { DuelRules } from '../types';

export interface DuelParams {
  heroMight: number;
  leaderMight: number;
  /** 무력차 원값 */
  rawDiff: number;
  /** 무력차(보정) = 원값을 상한으로 자른 값 */
  diff: number;
  rounds: number;
  target: number;
  /** 퍼펙트창 전체 폭(ms). 판정은 ±절반 */
  perfectMs: number;
  /** 굿창 전체 폭(ms) */
  goodMs: number;
  /** 자동 결투 승률(0~1) */
  autoWin: number;
  /** 링 수축 시간(초, 합별) */
  ringSecs: number[];
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function duelParams(heroMight: number, leaderMight: number, r: DuelRules): DuelParams {
  const rawDiff = heroMight - leaderMight;
  const diff = Math.min(rawDiff, r.mightDiffCap);
  const short = diff >= r.shortRoundsDiff;
  const rounds = short ? r.shortRounds : r.rounds;
  const target = short ? r.shortTarget : r.target;
  const perfectMs = clamp(r.perfectBase + r.perfectPerMight * diff, r.perfectMin, r.perfectMax);
  const goodMs = perfectMs * r.goodMult;
  const autoWin = clamp(r.autoBase + r.autoPerMight * diff, r.autoMin, r.autoMax);
  const ringSecs: number[] = [];
  for (let i = 0; i < rounds; i++) {
    // 무력 90 이상 적장: 합마다 링 속도 +10%
    const speed = leaderMight >= r.ringSpeedUpMight ? Math.pow(1 + r.ringSpeedUp, i) : 1;
    ringSecs.push(r.ringSecs / speed);
  }
  return { heroMight, leaderMight, rawDiff, diff, rounds, target, perfectMs, goodMs, autoWin, ringSecs };
}

/** 입력 오차(ms, 늦으면 +)로 합 점수: 퍼펙트 2 / 굿 1 / 미스 0 */
export function judgeTap(errMs: number | null, p: DuelParams): 0 | 1 | 2 {
  if (errMs == null) return 0;
  const e = Math.abs(errMs);
  if (e <= p.perfectMs / 2) return 2;
  if (e <= p.goodMs / 2) return 1;
  return 0;
}

export type DuelOutcome = 'perfect' | 'win' | 'lose';

export function outcomeOf(score: number, p: DuelParams): DuelOutcome {
  if (score >= p.rounds * 2) return 'perfect';
  return score >= p.target ? 'win' : 'lose';
}

/** 정규분포 난수(Box-Muller) */
export function gauss(rng: () => number = Math.random): number {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** 수동 입력 시뮬레이션: 입력 오차 ~ N(bias, sigma) ms. 반환 = 총점 */
export function simulateManual(p: DuelParams, sigma: number, bias = 0, rng: () => number = Math.random): number {
  let score = 0;
  for (let i = 0; i < p.rounds; i++) score += judgeTap(bias + sigma * gauss(rng), p);
  return score;
}
