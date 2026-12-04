// 진행 저장(브라우저 localStorage). 도감·병장기·무기 단련·갑옷·스테이지 별·마지막 편성·설정
// 검토안 v0.2 권고대로 버전 필드(v)를 둬서 이후 구조 변경 시 이관 가능하게 함
import type { GameData, Loadout, StageDef } from '../types';
import { deployHeroes, deployValid, leadDeploy } from './deploy';
import { tl } from '../i18n';

const KEY = 'samguk_td_save';
const VERSION = 1;

export interface SaveData {
  v: number;
  /** 스테이지 id → 최고 별(1~3) */
  stars: Record<string, number>;
  /** 도감 등록 적 */
  codex: Record<string, true>;
  /** 병장기 보유량 */
  armament: number;
  /** 영웅 id → 무기 단련 단계(0~) */
  forge: Record<string, number>;
  /** 갑옷 id → 보유 수 */
  armors: Record<string, number>;
  /** 첫 회 보상 기록(firstClear:1-1, threeStar:1-1, leaderKill:deng_mao, duelPerfect:deng_mao) */
  firsts: Record<string, true>;
  /** 스테이지 id → 마지막 편성 */
  loadouts: Record<string, Loadout>;
  settings: { reportCards: boolean; difficulty: DifficultyId; lang: 'ko' | 'en'; /** 음량 단계 0~10 */ bgmVol: number; sfxVol: number; /** 켜기/끄기(끄면 음량 단계는 그대로 보존) */ bgmOn?: boolean; sfxOn?: boolean; /** 1-1 튜토리얼을 끝까지 봤거나 건너뜀(설정에서 다시 보기 = false) */ tutorialDone?: boolean };
  /** 새로 시작을 한 번이라도 눌렀는지(이어하기 표시) */
  started: boolean;
  /** 일기토 전리품 보유(loot.json 아이템 id) */
  loot?: Record<string, true>;
  /** 전리품 장착: 아이템 id → 장수 id */
  lootEquip?: Record<string, string>;
  /** 주전(主戰, 기획안 v1.4 4-4): 3형제 중 1명. 캠페인 중 교체 불가. 옛 저장은 없음 → 이어하기 때 1회 선택 */
  mainHero?: string;
  /** 장수별 누적 경험치(기획안 v1.4 4-5). 없으면 0 */
  heroXp?: Record<string, number>;
  /** 첫 클리어 때 받은 경험치 기록(스테이지 → 장수 → 경험치) */
  xpLog?: Record<string, Record<string, number>>;
  /** 오프닝을 한 번 봤는지(끝까지 보거나 건너뛰면 true → 다음 실행부터 바로 타이틀) */
  introSeen?: boolean;
}

export type DifficultyId = 'easy' | 'normal' | 'hard';

function fresh(): SaveData {
  return { v: VERSION, stars: {}, codex: {}, armament: 0, forge: {}, armors: {}, firsts: {}, loadouts: {}, settings: { reportCards: true, difficulty: 'normal', lang: 'ko', bgmVol: 7, sfxVol: 7, bgmOn: true, sfxOn: true }, started: false };
}

let cache: SaveData | null = null;

export function loadSave(): SaveData {
  if (cache) return cache;
  let s = fresh();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<SaveData>;
      s = { ...s, ...p, settings: { ...s.settings, ...(p.settings ?? {}) }, v: VERSION };
    }
  } catch {
    /* 저장소 없음·손상: 새로 시작 */
  }
  cache = s;
  return s;
}

/** 저장 캐시 비우기(자동 플레이 봇이 localStorage를 직접 바꾼 뒤 호출) */
export function reloadSave() {
  cache = null;
}

export function writeSave() {
  if (!cache) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* 저장 불가(사생활 보호 모드 등): 이번 세션만 유지 */
  }
}

/** 이어할 진행이 있는지 */
export function hasProgress(): boolean {
  const s = loadSave();
  return s.started || Object.keys(s.stars).length > 0;
}

/** 새로 시작: 진행 초기화 + 난이도 지정(설정 중 보고 카드·언어는 유지) */
export function newGame(diff: DifficultyId) {
  const keep = loadSave().settings;
  const seen = loadSave().introSeen;
  cache = fresh();
  cache.settings = { ...keep, difficulty: diff };
  cache.introSeen = seen;
  cache.started = true;
  writeSave();
}

/** 주전 지정(새 캠페인 직후 또는 옛 저장 1회) */
export function setLead(id: string) {
  const s = loadSave();
  s.mainHero = id;
  writeSave();
}

export function resetSave() {
  const seen = loadSave().introSeen;
  cache = fresh();
  cache.introSeen = seen;
  writeSave();
}

/** 장비(무기 단련·찰갑) 해금 여부: gear.unlockAfter 스테이지 클리어 */
export function gearUnlocked(gd: GameData): boolean {
  return (loadSave().stars[gd.gear.unlockAfter] ?? 0) > 0;
}

/** 첫 회 보상 지급. 이미 받았으면 0 */
export function grantFirst(key: string, amount: number): number {
  const s = loadSave();
  if (s.firsts[key] || amount <= 0) return 0;
  s.firsts[key] = true;
  s.armament += amount;
  writeSave();
  return amount;
}

export function starsFor(gd: GameData, lives: number): number {
  const st = gd.gear.stars;
  return lives >= st.three ? 3 : lives >= st.two ? 2 : 1;
}

/** 승리 정산: 별 기록 + 첫 클리어·3성 병장기 + 해금 스테이지면 갑옷 지급. 반환: 받은 보상 문구 */
export function settleWin(gd: GameData, stage: StageDef, lives: number): { stars: number; lines: string[]; armament: number } {
  const s = loadSave();
  const stars = starsFor(gd, lives);
  const lines: string[] = [];
  let got = 0;
  if (stage.test) return { stars, lines, armament: 0 };
  const wasUnlocked = gearUnlocked(gd);
  s.stars[stage.id] = Math.max(s.stars[stage.id] ?? 0, stars);
  const fc = grantFirst(`firstClear:${stage.id}`, gd.gear.rewards.firstClear);
  if (fc) lines.push(tl('첫 클리어 병장기 +{0}', [fc]));
  got += fc;
  if (stars >= 3) {
    const ts = grantFirst(`threeStar:${stage.id}`, gd.gear.rewards.threeStar);
    if (ts) lines.push(tl('3성 첫 달성 병장기 +{0}', [ts]));
    got += ts;
  }
  if (!wasUnlocked && gearUnlocked(gd)) {
    for (const [id, a] of Object.entries(gd.gear.armors)) s.armors[id] = Math.max(s.armors[id] ?? 0, a.count);
    lines.push(tl('장비 해금: 무기 단련 1단계 · {0} 획득 (출진 준비에서 장착)', [Object.values(gd.gear.armors).map((a) => a.name).join('·')]));
  }
  writeSave();
  return { stars, lines, armament: got };
}

/** 단련 비용(다음 단계). 최대면 null */
export function forgeCost(gd: GameData, hero: string): number | null {
  const w = gd.gear.weapons[hero];
  const lv = loadSave().forge[hero] ?? 0;
  return w && lv < w.levels.length ? w.levels[lv].cost : null;
}

export function forge(gd: GameData, hero: string): boolean {
  const s = loadSave();
  const cost = forgeCost(gd, hero);
  if (cost == null || s.armament < cost || !gearUnlocked(gd)) return false;
  s.armament -= cost;
  s.forge[hero] = (s.forge[hero] ?? 0) + 1;
  writeSave();
  return true;
}

/** 단련 초기화: 무료, 100% 환급(기획안 8-5) */
export function resetForge(gd: GameData): number {
  const s = loadSave();
  let back = 0;
  for (const [hero, lv] of Object.entries(s.forge)) {
    const w = gd.gear.weapons[hero];
    if (!w) continue;
    for (let k = 0; k < lv; k++) back += w.levels[k]?.cost ?? 0;
  }
  s.forge = {};
  s.armament += back;
  writeSave();
  return back;
}

/** 도감 등록. 새로 등록했으면 true */
export function registerCodex(key: string): boolean {
  const s = loadSave();
  if (s.codex[key]) return false;
  s.codex[key] = true;
  writeSave();
  return true;
}

/** 테스트용: URL ?unlockall=1 → 장비 해금 + 병장기 9 + 찰갑 1 */
export function devUnlock(gd: GameData) {
  const s = loadSave();
  if (!gearUnlocked(gd)) s.stars[gd.gear.unlockAfter] = Math.max(1, s.stars[gd.gear.unlockAfter] ?? 0);
  for (const [id, a] of Object.entries(gd.gear.armors)) s.armors[id] = Math.max(s.armors[id] ?? 0, a.count);
  s.armament = Math.max(s.armament, 9);
  writeSave();
}

/** 편성 기본값: 마지막 편성(유효할 때) → 스테이지 기본(heroes, 쓸 수 있는 계책 전부) */
export function defaultLoadout(gd: GameData, stage: StageDef): Loadout {
  const pool = stage.heroPool ?? stage.heroes ?? [];
  const ld = leadDeploy(gd, stage);
  const base: Loadout = {
    heroes: ld ? deployHeroes(gd, stage, ld.lead) : [...(stage.heroes ?? [])],
    stratagems: (stage.stratagems ?? []).filter((id) => gd.stratagems[id]?.implemented).slice(0, gd.stratagemSlots),
    armor: {},
  };
  const last = loadSave().loadouts[stage.id];
  if (!last) return base;
  const heroesOk = ld ? deployValid(gd, stage, ld.lead, last.heroes) : stage.heroPool ? last.heroes.length === (stage.heroes?.length ?? 2) && last.heroes.every((h) => pool.includes(h)) : false;
  const heroes = heroesOk ? [...last.heroes] : base.heroes;
  const strat = last.stratagems.filter((id) => (stage.stratagems ?? []).includes(id) && gd.stratagems[id]?.implemented);
  const armor: Record<string, string> = {};
  if (stage.gear && gearUnlocked(gd)) {
    const used: Record<string, number> = {};
    for (const [h, a] of Object.entries(last.armor ?? {})) {
      if (!heroes.includes(h) || !gd.gear.armors[a]) continue;
      if ((used[a] ?? 0) >= (loadSave().armors[a] ?? 0)) continue;
      used[a] = (used[a] ?? 0) + 1;
      armor[h] = a;
    }
  }
  return { heroes, stratagems: strat.length ? strat : base.stratagems, armor };
}
