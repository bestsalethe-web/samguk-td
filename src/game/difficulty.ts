// 난이도(입문·보통·어려움): rules.json "difficulty" 배율. 보통 = 기존 밸런스 그대로(1.0)
import type { DifficultyDef, GameData } from '../types';
import { loadSave, type DifficultyId } from './save';

export const DIFF_IDS: DifficultyId[] = ['easy', 'normal', 'hard'];
const FALLBACK: Record<DifficultyId, DifficultyDef> = {
  easy: { name: '입문', enemyHp: 0.8, enemyAtk: 0.85 },
  normal: { name: '보통', enemyHp: 1, enemyAtk: 1 },
  hard: { name: '어려움', enemyHp: 1.15, enemyAtk: 1.1 },
};
/** 카드 인장 글자 */
export const DIFF_SEAL: Record<DifficultyId, string> = { easy: '易', normal: '常', hard: '難' };
export const DIFF_TAG: Record<DifficultyId, string> = {
  easy: '이야기를 따라 편하게',
  normal: '기획한 그대로의 전투',
  hard: '배치와 일기토를 깊게 읽어야',
};

export function diffDef(gd: GameData, id: DifficultyId): DifficultyDef {
  const d = gd.rules.difficulty?.[id];
  if (id === 'normal') return { ...FALLBACK.normal, ...(d ? { name: d.name } : {}) };
  return d ? { ...FALLBACK[id], ...d } : FALLBACK[id];
}

export function currentDiff(): DifficultyId {
  const d = loadSave().settings.difficulty;
  return DIFF_IDS.includes(d) ? d : 'normal';
}

const pct = (m: number) => {
  const v = Math.round((m - 1) * 100);
  return v === 0 ? '±0%' : `${v > 0 ? '+' : '−'}${Math.abs(v)}%`;
};

/** 수치 설명 줄(예: 적 병력 −20% · 공격 −15%) */
export function diffLines(gd: GameData, id: DifficultyId): string[] {
  const d = diffDef(gd, id);
  if (id === 'normal') return ['적 병력·공격 기준값', '(밸런스 조정 그대로)'];
  return [`적 병력(HP) ${pct(d.enemyHp)}`, `적 공격 ${pct(d.enemyAtk)}`];
}
