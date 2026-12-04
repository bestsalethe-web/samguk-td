// 장수 성장(기획안 v1.4 4-5): 캠페인 영구 레벨
// - 경험치는 스테이지 첫 클리어 때만(재도전 0, 사용자 결정 12-04)
// - 배분: 정식 출전 100% · 원군/조건부 합류 80% · 비출전(후방 수련) 60%
// - 출전 레벨 = min(누적 레벨, 장별 상한)을 스테이지 권장 하한(heroLevel) 이상으로 올림
import type { GameData, Loadout, StageDef } from '../types';
import { brothers, restBrothers } from './deploy';
import { loadSave, writeSave } from './save';

/** 경험치 그래프·기록에 나오는 장수(3형제 + 경험치가 있는 장수) */
export function xpRoster(gd: GameData): string[] {
  return Array.from(new Set([...brothers(gd), ...Object.keys(loadSave().heroXp ?? {})])).filter((id) => gd.heroes[id]);
}

/** 스테이지 첫 클리어 때 받은 경험치(없으면 null) */
export function stageXpLog(stageId: string): Record<string, number> | null {
  return loadSave().xpLog?.[stageId] ?? null;
}

export function chapterOf(stage: StageDef): string {
  return stage.id.split('-')[0];
}

export function xpOf(id: string): number {
  return loadSave().heroXp?.[id] ?? 0;
}

/** 누적 경험치 → 레벨(상한 없음) */
export function levelFromXp(gd: GameData, xp: number): number {
  const curve = gd.heroRules.growth?.xpCurve ?? [0];
  let lv = 1;
  curve.forEach((need, i) => {
    if (xp >= need) lv = i + 1;
  });
  return lv;
}

/** 다음 레벨까지: [현재 레벨 시작, 다음 레벨 시작] (최대면 null) */
export function xpSpan(gd: GameData, xp: number): [number, number] | null {
  const curve = gd.heroRules.growth?.xpCurve ?? [0];
  const lv = levelFromXp(gd, xp);
  return lv < curve.length ? [curve[lv - 1], curve[lv]] : null;
}

/** 이 스테이지에서 싸우는 레벨. floored = 권장 하한으로 올려 준 경우, capped = 장별 상한에 걸린 경우 */
export function battleLevel(gd: GameData, stage: StageDef, id: string): { level: number; own: number; floored: boolean; capped: boolean } {
  const floor = stage.heroLevel ?? 1;
  const g = gd.heroRules.growth;
  if (!g || !stage.deploy) return { level: floor, own: floor, floored: false, capped: false };
  const own = levelFromXp(gd, xpOf(id));
  const cap = g.cap[chapterOf(stage)] ?? 10;
  const capped = Math.min(own, cap);
  return { level: Math.max(floor, capped), own, floored: capped < floor, capped: own > cap };
}

/** 첫 클리어 기본 경험치 */
export function stageXp(gd: GameData, stage: StageDef): number {
  const g = gd.heroRules.growth;
  if (!g) return 0;
  const v = g.stageXp[chapterOf(stage)];
  if (Array.isArray(v)) {
    const idx = Number(stage.id.split('-')[1]) - 1;
    return v[idx] ?? v[v.length - 1] ?? 0;
  }
  return v ?? 0;
}

export interface XpLine {
  id: string;
  name: string;
  role: 'deployed' | 'support' | 'rest';
  gain: number;
  before: number;
  after: number;
  lvBefore: number;
  lvAfter: number;
}

/**
 * 승리 정산(settleWin 전에 호출: 첫 클리어 여부를 별 기록으로 판단).
 * 반환 null = 경험치 대상 아님(실측 스테이지·성장 규칙 없음), [] = 재도전(경험치 없음)
 */
export function settleXp(gd: GameData, stage: StageDef, lo: Loadout, stars: number, duel: Record<string, number>): XpLine[] | null {
  const g = gd.heroRules.growth;
  if (!g || stage.test || !stage.deploy) return null;
  const sv = loadSave();
  if ((sv.stars[stage.id] ?? 0) > 0) return [];
  const base = stageXp(gd, stage) * (stars >= 3 ? 1 + g.starBonus : 1);
  const deployed = lo.heroes;
  const support = stage.deploy.reinforce || stage.deploy.lateJoin ? restBrothers(gd, deployed) : [];
  const roster = xpRoster(gd);
  sv.heroXp = sv.heroXp ?? {};
  sv.xpLog = sv.xpLog ?? {};
  const log: Record<string, number> = {};
  const out: XpLine[] = [];
  for (const id of roster) {
    const role: XpLine['role'] = deployed.includes(id) ? 'deployed' : support.includes(id) ? 'support' : 'rest';
    const gain = Math.round(base * g.share[role] + (duel[id] ?? 0));
    const before = sv.heroXp[id] ?? 0;
    const after = before + gain;
    sv.heroXp[id] = after;
    log[id] = gain;
    out.push({ id, name: gd.heroes[id].name, role, gain, before, after, lvBefore: levelFromXp(gd, before), lvAfter: levelFromXp(gd, after) });
  }
  sv.xpLog[stage.id] = log;
  writeSave();
  return out;
}
