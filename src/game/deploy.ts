// 장수 투입 규칙(주장 제도, 기획안 v1.4 4-4)
// 주장 = 새 캠페인 시작 시 고른 3형제 중 1명. 모든 스테이지 1번 슬롯 고정.
// 스테이지 deploy.count = 정식 출전 인원(주장 포함). 남은 형제는 원군(reinforce) 또는 조건부 합류(lateJoin)
import type { DeployDef, GameData, LeadBanner, Loadout, StageDef } from '../types';
import { loadSave } from './save';

export function brothers(gd: GameData): string[] {
  return gd.heroRules.lead?.brothers ?? ['liu_bei', 'guan_yu', 'zhang_fei'];
}

/** 저장된 주장(없으면 null) */
export function currentLead(gd: GameData): string | null {
  const id = loadSave().mainHero;
  return id && brothers(gd).includes(id) ? id : null;
}

export function deployPool(gd: GameData, d: DeployDef): string[] {
  return (d.pool ?? brothers(gd)).filter((id) => gd.heroes[id]);
}

/** 주장 제도 적용 스테이지인지(deploy 있고 주장 정해짐) */
export function leadDeploy(gd: GameData, stage: StageDef): { d: DeployDef; lead: string } | null {
  const lead = currentLead(gd);
  return stage.deploy && lead ? { d: stage.deploy, lead } : null;
}

/** 출전하지 않은 형제(원군·합류 대상) */
export function restBrothers(gd: GameData, heroes: string[]): string[] {
  return brothers(gd).filter((id) => !heroes.includes(id) && gd.heroes[id]);
}

/** 주장 + 추천 순서로 자유 슬롯 채운 기본 편성 */
export function deployHeroes(gd: GameData, stage: StageDef, lead: string, prev?: string[]): string[] {
  const d = stage.deploy!;
  const pool = deployPool(gd, d);
  const out = [lead];
  for (const id of prev ?? []) if (out.length < d.count && id !== lead && pool.includes(id) && !out.includes(id)) out.push(id);
  for (const id of [...(d.recommend ?? []), ...pool]) if (out.length < d.count && !out.includes(id) && pool.includes(id)) out.push(id);
  return out;
}

/** 편성이 주장 규칙에 맞는지 */
export function deployValid(gd: GameData, stage: StageDef, lead: string, heroes: string[]): boolean {
  const d = stage.deploy!;
  const pool = deployPool(gd, d);
  return heroes.length === d.count && heroes[0] === lead && new Set(heroes).size === heroes.length && heroes.every((h) => pool.includes(h));
}

/** 이 편성이 단독 출전(단기 보정 대상)인지 */
export function isSolo(stage: StageDef, lo: Loadout): boolean {
  return !!stage.deploy && stage.deploy.count === 1 && lo.heroes.length === 1;
}

/** 편성의 주장기(주장이 출전 중일 때) */
export function bannerOf(gd: GameData, stage: StageDef, lo: Loadout): { lead: string; banner: LeadBanner } | null {
  const lead = currentLead(gd);
  if (!stage.deploy || !lead || lo.heroes[0] !== lead) return null;
  const banner = gd.heroRules.lead?.banners[lead];
  return banner ? { lead, banner } : null;
}
