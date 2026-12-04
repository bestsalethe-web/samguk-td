// 진행 저장(브라우저 localStorage). 도감·병장기·무기 단련·갑옷·스테이지 별·마지막 편성·설정
// 검토안 v0.2 권고대로 버전 필드(v)를 둬서 이후 구조 변경 시 이관 가능하게 함
import type { GameData, Loadout, StageDef } from '../types';
import { deployHeroes, deployValid, leadDeploy } from './deploy';
import { tl } from '../i18n';

// 저장 슬롯 3칸(PR 52~): 진행은 슬롯별 키, 환경설정(언어·음량·적 정보 카드·튜토리얼·오프닝 시청)은 전역 키.
// 옛 단일 저장(samguk_td_save)은 처음 실행 때 슬롯 1로 자동 이전하고, 원본은 백업으로 그대로 둔다.
const LEGACY_KEY = 'samguk_td_save';
const GLOBAL_KEY = 'samguk_td_global';
const SLOT_PREFIX = 'samguk_td_slot_';
export const SLOT_COUNT = 3;
const VERSION = 2;
/** 내보내기 파일 표식 */
const EXPORT_FORMAT = 'samguk-td-save';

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
  /** difficulty 만 슬롯별, 나머지는 전역 */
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
  /** 오프닝을 한 번 봤는지(전역) */
  introSeen?: boolean;
  /** 마지막 저장 시각(ms, 슬롯 요약 표시) */
  savedAt?: number;
}

export type DifficultyId = 'easy' | 'normal' | 'hard';
const DIFFS: DifficultyId[] = ['easy', 'normal', 'hard'];

type GlobalSettings = Omit<SaveData['settings'], 'difficulty'>;
interface GlobalData {
  settings: Partial<GlobalSettings>;
  introSeen?: boolean;
  /** 지금 쓰는 슬롯(1~3) */
  slot: number;
  /** 옛 단일 저장 이전 완료 */
  migrated?: boolean;
}

function fresh(): SaveData {
  return { v: VERSION, stars: {}, codex: {}, armament: 0, forge: {}, armors: {}, firsts: {}, loadouts: {}, settings: { reportCards: true, difficulty: 'normal', lang: 'ko', bgmVol: 7, sfxVol: 7, bgmOn: true, sfxOn: true }, started: false };
}

const slotKey = (n: number) => `${SLOT_PREFIX}${n}`;

function readJSON(k: string): unknown {
  try {
    const raw = localStorage.getItem(k);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null; // 저장소 없음·손상
  }
}

function writeJSON(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* 저장 불가(사생활 보호 모드 등): 이번 세션만 유지 */
  }
}

const isObj = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o);

/** 진행이 들어 있는 저장인가 */
function progressOf(p: Partial<SaveData> | null): boolean {
  return !!p && (!!p.started || Object.keys(p.stars ?? {}).length > 0);
}

/** 슬롯에 넣을 부분만(전역 설정·오프닝 시청 제외) */
function slotPart(s: Partial<SaveData>): Partial<SaveData> {
  const { settings, introSeen: _i, ...rest } = s;
  return { ...rest, v: VERSION, settings: { difficulty: settings?.difficulty ?? 'normal' } as SaveData['settings'] };
}

function globalSettings(st: Partial<SaveData['settings']> | undefined): Partial<GlobalSettings> {
  const { difficulty: _d, ...rest } = st ?? {};
  return rest;
}

let gcache: GlobalData | null = null;

/** 전역 데이터. 처음 한 번 옛 단일 저장을 슬롯 1로 옮긴다(진행 손실 없음, 원본 키는 백업으로 남김) */
function loadGlobal(): GlobalData {
  if (gcache) return gcache;
  const raw = readJSON(GLOBAL_KEY);
  let g: GlobalData = isObj(raw) ? { settings: {}, slot: 1, ...(raw as Partial<GlobalData>) } : { settings: {}, slot: 1 };
  if (!g.migrated) {
    const legacy = readJSON(LEGACY_KEY);
    if (isObj(legacy)) {
      const old = legacy as Partial<SaveData>;
      g = { ...g, settings: { ...globalSettings(old.settings), ...g.settings }, introSeen: g.introSeen || old.introSeen };
      if (progressOf(old) && !isObj(readJSON(slotKey(1)))) writeJSON(slotKey(1), { ...slotPart(old), savedAt: old.savedAt ?? Date.now() });
    }
    g.migrated = true;
    writeJSON(GLOBAL_KEY, g);
  }
  if (!(g.slot >= 1 && g.slot <= SLOT_COUNT)) g.slot = 1;
  gcache = g;
  return g;
}

function saveGlobal() {
  if (gcache) writeJSON(GLOBAL_KEY, gcache);
}

/** 슬롯 원본(진행 없으면 null) */
function readSlot(n: number): Partial<SaveData> | null {
  const p = readJSON(slotKey(n));
  return isObj(p) && progressOf(p as Partial<SaveData>) ? (p as Partial<SaveData>) : null;
}

/** 슬롯 진행 + 전역 설정을 합친 전체 저장 */
function merged(p: Partial<SaveData> | null, g: GlobalData): SaveData {
  const s = fresh();
  const diff = p?.settings?.difficulty;
  return { ...s, ...(p ?? {}), settings: { ...s.settings, ...g.settings, difficulty: diff && DIFFS.includes(diff) ? diff : 'normal' }, introSeen: g.introSeen, v: VERSION };
}

let cache: SaveData | null = null;

export function loadSave(): SaveData {
  if (cache) return cache;
  const g = loadGlobal();
  cache = merged(readSlot(g.slot), g);
  return cache;
}

/** 저장 캐시 비우기(자동 플레이 봇이 localStorage를 직접 바꾼 뒤 호출) */
export function reloadSave() {
  cache = null;
  gcache = null;
}

export function writeSave() {
  if (!cache) return;
  const g = loadGlobal();
  g.settings = globalSettings(cache.settings);
  g.introSeen = cache.introSeen;
  saveGlobal();
  // 빈 슬롯(새로 시작 전)에는 설정만 바뀌어도 기록을 만들지 않음
  if (!progressOf(cache)) return;
  cache.savedAt = Date.now();
  writeJSON(slotKey(g.slot), slotPart(cache));
}

/** 지금 쓰는 슬롯 진행이 있는지 */
export function hasProgress(): boolean {
  return progressOf(loadSave());
}

/** 어느 슬롯이든 진행이 있는지(타이틀 「이어하기」 표시) */
export function anyProgress(): boolean {
  loadGlobal();
  for (let n = 1; n <= SLOT_COUNT; n++) if (readSlot(n)) return true;
  return false;
}

export function activeSlot(): number {
  return loadGlobal().slot;
}

/** 슬롯 전환(이후 자동 저장은 이 슬롯에) */
export function selectSlot(n: number) {
  const g = loadGlobal();
  if (cache) {
    g.settings = globalSettings(cache.settings);
    g.introSeen = cache.introSeen;
  }
  g.slot = Math.min(SLOT_COUNT, Math.max(1, Math.round(n)));
  saveGlobal();
  cache = null;
}

/** 슬롯 요약용 저장(진행 없으면 null). 지금 슬롯은 메모리 값 그대로 */
export function peekSlot(n: number): SaveData | null {
  const g = loadGlobal();
  if (n === g.slot && cache) return progressOf(cache) ? cache : null;
  const p = readSlot(n);
  return p ? merged(p, g) : null;
}

/** 가장 최근에 저장한 진행 슬롯(없으면 지금 슬롯) */
export function latestSlot(): number {
  let best = activeSlot();
  let t = -1;
  for (let n = 1; n <= SLOT_COUNT; n++) {
    const s = peekSlot(n);
    if (s && (s.savedAt ?? 0) > t) {
      t = s.savedAt ?? 0;
      best = n;
    }
  }
  return best;
}

export function deleteSlot(n: number) {
  try {
    localStorage.removeItem(slotKey(n));
  } catch {
    /* 무시 */
  }
  if (n === activeSlot() && cache) {
    const keep = cache.settings;
    const seen = cache.introSeen;
    cache = fresh();
    cache.settings = { ...keep, difficulty: 'normal' };
    cache.introSeen = seen;
  }
}

/** 내보내기: 슬롯 진행을 JSON 문자열로(없으면 null) */
export function exportSlot(n: number): string | null {
  const s = peekSlot(n);
  if (!s) return null;
  return JSON.stringify({ format: EXPORT_FORMAT, v: VERSION, exportedAt: new Date().toISOString(), data: slotPart(s) }, null, 1);
}

export type ImportResult = { ok: true; data: SaveData } | { ok: false; reason: string };

const numRec = (o: unknown, max = 1e9): Record<string, number> | null => {
  if (o == null) return {};
  if (!isObj(o)) return null;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(o)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
    out[k] = Math.min(max, Math.floor(v));
  }
  return out;
};
const trueRec = (o: unknown): Record<string, true> | null => {
  if (o == null) return {};
  if (!isObj(o)) return null;
  const out: Record<string, true> = {};
  for (const [k, v] of Object.entries(o)) if (v) out[k] = true;
  return out;
};
const strRec = (o: unknown): Record<string, string> | null => {
  if (o == null) return {};
  if (!isObj(o)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) {
    if (typeof v !== 'string') return null;
    out[k] = v;
  }
  return out;
};

/** 가져오기 파일 검사(형식·버전·필드 타입). 통과하면 정리된 저장을 돌려줌(아직 쓰지 않음) */
export function parseImport(text: string): ImportResult {
  if (text.length > 2_000_000) return { ok: false, reason: tl('파일이 너무 큽니다.') };
  let f: unknown;
  try {
    f = JSON.parse(text);
  } catch {
    return { ok: false, reason: tl('JSON 파일이 아니거나 손상되었습니다.') };
  }
  if (!isObj(f) || f.format !== EXPORT_FORMAT || !isObj(f.data)) return { ok: false, reason: tl('삼국 수성전 저장 파일이 아닙니다.') };
  if (typeof f.v !== 'number' || f.v < 1) return { ok: false, reason: tl('저장 파일 버전을 알 수 없습니다.') };
  if (f.v > VERSION) return { ok: false, reason: tl('더 새 버전의 게임에서 만든 파일입니다. 게임을 새로 고친 뒤 다시 시도하십시오.') };
  const d = f.data;
  const bad = { ok: false as const, reason: tl('저장 내용이 올바르지 않습니다.') };
  const stars = numRec(d.stars, 3);
  const forge = numRec(d.forge, 99);
  const armors = numRec(d.armors, 99);
  const heroXp = numRec(d.heroXp);
  const codex = trueRec(d.codex);
  const firsts = trueRec(d.firsts);
  const loot = trueRec(d.loot);
  const lootEquip = strRec(d.lootEquip);
  if (!stars || !forge || !armors || !heroXp || !codex || !firsts || !loot || !lootEquip) return bad;
  if (typeof d.armament !== 'number' || !Number.isFinite(d.armament) || d.armament < 0) return bad;
  if (d.loadouts != null && !isObj(d.loadouts)) return bad;
  if (d.xpLog != null && !isObj(d.xpLog)) return bad;
  if (d.mainHero != null && typeof d.mainHero !== 'string') return bad;
  const diff = isObj(d.settings) ? (d.settings.difficulty as DifficultyId) : 'normal';
  const p: Partial<SaveData> = {
    stars,
    codex,
    armament: Math.floor(d.armament),
    forge,
    armors,
    firsts,
    loadouts: (d.loadouts ?? {}) as Record<string, Loadout>,
    started: true,
    loot,
    lootEquip,
    mainHero: (d.mainHero as string | undefined) || undefined,
    heroXp,
    xpLog: (d.xpLog ?? {}) as SaveData['xpLog'],
    savedAt: typeof d.savedAt === 'number' ? d.savedAt : Date.now(),
    settings: { difficulty: DIFFS.includes(diff) ? diff : 'normal' } as SaveData['settings'],
  };
  return { ok: true, data: merged(p, loadGlobal()) };
}

/** 검사를 통과한 저장을 슬롯에 덮어씀 */
export function importToSlot(n: number, data: SaveData) {
  writeJSON(slotKey(n), { ...slotPart(data), savedAt: Date.now() });
  if (n === activeSlot()) cache = null;
}

/** 새로 시작: 지금 슬롯 진행 초기화 + 난이도 지정(전역 설정은 유지) */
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

/** 지금 슬롯 진행 초기화(설정 「진행 초기화」) */
export function resetSave() {
  const keep = loadSave().settings;
  const seen = loadSave().introSeen;
  deleteSlot(activeSlot());
  cache = fresh();
  cache.settings = { ...keep };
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
