export interface Pt { x: number; y: number }

export type TowerFamily = 'archer' | 'barracks' | 'mage' | 'siege';

/** 숙련 스킬 1레벨분 효과(그 레벨의 총합). 기획안 5-3 */
export interface MasteryLevel {
  attackSpeedPct?: number;
  damagePct?: number;
  soldierHpPct?: number;
  splashAdd?: number;
  slowDur?: number;
}

export interface MasteryDef {
  name: string;
  costs: number[];
  desc: string[];
  levels: MasteryLevel[];
}

export interface TowerDef {
  family: TowerFamily;
  /** 건물 이미지(PNG, 발판 중심 하단 기준). 없으면 임시 사각형 */
  image?: string;
  /** 병영 병사 동작 스프라이트 메타 경로 */
  soldierSprite?: string;
  tier: number;
  name: string;
  cost: number;
  dmgMin: number;
  dmgMax: number;
  attackSpeed: number;
  range?: number;
  next?: string;
  soldierCount?: number;
  soldierHp?: number;
  soldierArmor?: number;
  respawn?: number;
  rallyRange?: number;
  blockRange?: number;
  cavalryBonus?: number;
  /** physical: 물리방어 적용, magic: 술법저항 적용(물리방어 무시) */
  damageType?: 'physical' | 'magic';
  /** 공성: 착탄 광역 반경(px) */
  splashRadius?: number;
  /** 착탄·피격 감속 */
  slowPct?: number;
  slowDur?: number;
  /** 책사 3단계: 피격 적 술법저항 감소(%p, 중첩 없음) */
  magicResistShred?: number;
  /** 궁병 3단계: n발마다 1발 관통 */
  pierceEvery?: number;
  /** 3단계 숙련 스킬 */
  mastery?: MasteryDef;
}

export interface EnemyDef {
  name: string;
  kind: string; // 일반 | 적장 | 보스
  hp: number;
  speed: number;
  armor: number;
  magicResist: number;
  gold: number;
  livesCost: number;
  meleeMin: number;
  meleeMax: number;
  meleeInterval: number;
  vsSoldierMult?: number;
  healAura?: { radius: number; perSec: number };
  ranged?: { range: number };
  breakBlockAfter?: number;
  cavalry?: boolean;
  archerReduction?: number;
  /** 첩보 0단계 표시 계열(보병·기병·공중·수군). 없으면 cavalry 기준 */
  category?: string;
  /** 사기 저항(기획안 3-5). 없으면 하 */
  morale?: MoraleGrade;
  /** 적장 무력(있으면 일기토 대상) */
  power?: number;
  /** 생존 중 소속 웨이브 사기 초당 회복(적장 0.5, 북잡이 1) */
  moraleRegen?: number;
  /** 공중 유닛: 길막기·공성 공격 불가 */
  flying?: boolean;
  /** 주변 적 이속 증가 오라(북잡이) */
  speedAura?: { radius: number; pct: number };
  /** 주변 적 받는 피해 감소 오라(장보, 자신 제외) */
  guardAura?: { radius: number; pct: number };
  /** 동작 스프라이트 메타(JSON) 경로(걷기·공격 2행). 없으면 임시 도형 */
  sprite?: string;
  /** 적 정보 카드·도감(기획안 9장) */
  report?: EnemyReport;
  /** 보스 스킬(장각, 기획안 6-1) */
  bossSkills?: BossSkills;
}

export interface EnemyReport {
  /** true면 카드 없이 도감에만 등록 */
  basic?: boolean;
  traits: string[];
  weak: TowerFamily[];
  history: string;
}

export interface BossSkills {
  summon?: { enemy: string; every: number; count: number; first?: number };
  lightning?: { every: number; stun: number; first?: number };
  rally?: { hpBelow: number; healPct: number };
}

export type MoraleGrade = '하' | '중' | '상' | '면역' | '지휘관';

/** 사기 게이지 규칙(기획안 3-5). rules.json morale */
export interface MoraleRules {
  start: number;
  regenCap: number;
  killLoss: Record<string, number>;
  leaderKill: number;
  duelWin: number;
  duelPerfect: number;
  duelAutoWin: number;
  duelLose: number;
  leak: number;
  regenMaxPerSec: number;
  roar: number;
  roarWaveMax: number;
  shaken: number;
  confused: number;
  collapse: number;
  shakenSpeed: number;
  shakenAtk: number;
  confuseEvery: number;
  confuseFleeChance: number;
  collapseMidFleeChance: number;
  collapseHighSpeed: number;
  collapseBonus: number;
  fleeGoldKilled: number;
  fleeGoldEscaped: number;
  fleeSpeedMult: number;
}

/** 일기토 규칙(기획안 3-6). rules.json duel */
export interface DuelRules {
  pickSecs: number;
  mightDiffCap: number;
  rounds: number;
  target: number;
  shortRoundsDiff: number;
  shortRounds: number;
  shortTarget: number;
  perfectBase: number;
  perfectPerMight: number;
  perfectMin: number;
  perfectMax: number;
  goodMult: number;
  ringSecs: number;
  ringSpeedUpMight: number;
  ringSpeedUp: number;
  /** 합마다 링 속도 증가율(모든 적장) */
  ringRoundSpeedUp?: number;
  /** 합별 판정창 배율 [1합, 2합, …] */
  roundWindowMult?: number[];
  autoBase: number;
  autoPerMight: number;
  autoMin: number;
  autoMax: number;
  loseAtkBuff: number;
  loseAtkSecs: number;
}

export interface SpawnDef { enemy: string; count: number; interval: number; delay: number; path: number }
export interface WaveDef { spawns: SpawnDef[]; earlyCallMax: number }

export interface StageDef {
  id: string;
  name: string;
  note: string;
  startGold: number;
  lives: number;
  towerTierCap: number;
  families: string[];
  paths: Pt[][];
  slots: Pt[];
  waves: WaveDef[];
  heroStandInDamageMult?: number;
  /** 출전 영웅 id(기획안 3-1). 없으면 영웅 없음 */
  heroes?: string[];
  /** 영웅 시작 위치(heroes 순서). 없으면 첫 경로 중간 */
  heroSpots?: Pt[];
  /** 스테이지 영웅 레벨(1장 예상 레벨 1/2/3, 밸런스 시트 v0.3) */
  heroLevel?: number;
  /** 원군 영웅(1-2 장비): 지정 위치에 duration초 소환, 재사용 대기 cooldown초 */
  reinforcements?: ReinforcementDef[];
  /** 스테이지당 일기토 횟수(기획안 3-6: 1-1·1-2 1회, 1-3 2회) */
  duels?: number;
  /** 공중 전용 경로 번호(paths 인덱스). 길로 그리지 않고 점선 표시 */
  airPaths?: number[];
  /** 정식 맵 배경 이미지(public 기준 경로). 있으면 길·본진·부지 석축을 그림으로 대체 */
  background?: string;
  /** 본진 표시 위치(배경 그림 속 본진). 없으면 경로 끝 */
  baseLabel?: Pt;
  /** 맵 오브젝트(기획안 3-10). MVP는 의용군 모병소(recruit)만 */
  objects?: MapObjectDef[];
  /** 쓸 수 있는 계책(stratagems.json 키) */
  stratagems?: string[];
  /** 영웅 장비 효과 적용(1-3) */
  gear?: boolean;
  /** 출진 준비 첩보: 지형 설명 */
  terrain?: string;
  /** 출진 준비에서 고를 수 있는 영웅(2명 선택). 없으면 heroes 고정 */
  heroPool?: string[];
  /** 스테이지 난이도 보정: 일반 적 체력 배율(적장·보스 제외) */
  enemyHpMult?: number;
  /** 실측용 스테이지(보상·도감 카드 없음) */
  test?: boolean;
}

export interface StratagemDef {
  name: string;
  unlock: string;
  implemented: boolean;
  cooldown: number;
  desc: string;
  militia?: number;
  duration?: number;
  snap?: number;
  radius?: number;
  dps?: number;
  moraleLoss?: number;
  moraleMinHits?: number;
}

export interface WeaponLevel {
  cost: number;
  atk: number;
  desc: string;
  flurryAdd?: number;
  bleedSecsAdd?: number;
  slowSecsAdd?: number;
}

export interface GearData {
  unlockAfter: string;
  weapons: Record<string, { name: string; levels: WeaponLevel[] }>;
  armors: Record<string, { name: string; armorAdd: number; speedMult: number; count: number; desc: string }>;
  rewards: { firstClear: number; threeStar: number; leaderKill: number; duelPerfect: number };
  stars: { three: number; two: number };
}

/** 출진 준비 결과(전투 씬 입력) */
/** 일기토 전리품(loot.json) */
export type LootSlot = 'weapon' | 'armor' | 'treasure';
export interface LootItem {
  leader: string;
  slot: LootSlot;
  name: string;
  hanja: string;
  atk?: number;
  hp?: number;
  armor?: number;
  cd?: number;
  desc: string;
  lore: string;
}
export interface LootData {
  slots: Record<LootSlot, string>;
  items: Record<string, LootItem>;
}

export interface Loadout {
  heroes: string[];
  stratagems: string[];
  /** 영웅 id → 갑옷 id */
  armor: Record<string, string>;
}

/** 의용군 모병소: 탭 → 금 지불 → 의용병 n명이 집결지(rally)로 duration초 합류, 재사용 대기 cooldown초 */
export interface MapObjectDef {
  type: 'recruit';
  name: string;
  x: number;
  y: number;
  rally: Pt;
  cost: number;
  cooldown: number;
  duration: number;
  militia: number;
  /** bonusHero가 출전 중이면 이 수만큼(유비 출전 시 6명) */
  militiaBonus?: number;
  bonusHero?: string;
}

export interface ReinforcementDef {
  hero: string;
  duration: number;
  cooldown: number;
  /** 이 웨이브(1부터) 시작 후 사용 가능 */
  fromWave: number;
  level?: number;
}

export type SkillKind = 'flurry' | 'rally' | 'cleave' | 'roar' | 'sweep' | 'heal_aura' | 'war_god' | 'loyalty' | 'drunken';

/** 스킬 수치는 레벨별 배열(index 0 = Lv1). 기획안 4-1 */
export interface HeroSkillDef {
  id: string;
  name: string;
  kind: SkillKind;
  active: boolean;
  cooldown?: number;
  desc: string;
  [param: string]: unknown;
}

export interface HeroDef {
  name: string;
  title: string;
  role: string;
  hp: number;
  dmgMin: number;
  dmgMax: number;
  attackSpeed: number;
  speed: number;
  armor: number;
  might: number;
  color: number | string;
  skills: HeroSkillDef[];
  /** 동작 스프라이트 메타(JSON) 경로. art_ref/build_sprites.py 출력. 없으면 회색 도형 */
  sprite?: string;
  /** 대기 정지 자세로 쓸 시트 프레임 번호(0~3 = 대기 행). 기본 0 */
  idleFrame?: number;
}

export interface HeroRules {
  levelGrowth: number;
  respawn: number;
  meleeRange: number;
  engageRange: number;
  bondRadius: number;
  spriteScale?: number;
  bond2Atk: number;
  bond3Atk: number;
  bond3DamageTaken: number;
  militia: { hp: number; dmgMin: number; dmgMax: number; attackSpeed: number; armor: number };
}

export interface SpriteMeta {
  key: string;
  image: string;
  frameWidth: number;
  frameHeight: number;
  origin: { x: number; y: number };
  /** 게임 표시 키에 맞춘 배율(아트 시트 메타) */
  displayScale?: number;
  /** 게임 화면 표시 키(px, 적·병사 시트) */
  displayHeightPx?: number;
  /** 원본이 왼쪽을 보고 그려졌으면 true(좌우 반전 기준 뒤집기) */
  faceLeft?: boolean;
  anims: { key: string; frames: number[]; frameRate: number; repeat: number }[];
  /** 로드 시 채움: 이미지 URL */
  url?: string;
}

export interface Rules {
  waveWait: number;
  earlyCallPerSec: number;
  hpGrowthPerWave: number;
  sellRefund: number;
  sellRefundBeforeWave: number;
  projectileSpeed: number;
  soldierSpeed: number;
  heroStandInDamageMult: number;
  /** 공성 투석 비행 시간(초) */
  siegeFlightTime?: number;
  /** 첩보 예고 등급 조건(기획안 3-9) */
  intel?: { grade1: { family: string; minTier: number }; grade2: { family: string; minTier: number } };
  morale: MoraleRules;
  duel: DuelRules;
  /** 난이도 배율(입문·보통·어려움). 보통 = 1.0 */
  difficulty?: Record<string, DifficultyDef>;
}

export interface DifficultyDef {
  name: string;
  /** 적 HP 배율 */
  enemyHp: number;
  /** 적 공격(근접·원거리) 배율 */
  enemyAtk: number;
}

export interface GameData {
  towers: Record<string, TowerDef>;
  enemies: Record<string, EnemyDef>;
  rules: Rules;
  stages: StageDef[];
  heroes: Record<string, HeroDef>;
  heroRules: HeroRules;
  sprites: Record<string, SpriteMeta>;
  /** 적·적장·보스·병영 병사 스프라이트(키 = 메타 key) */
  unitSprites: Record<string, SpriteMeta>;
  /** 타워 이미지 경로(키 = 타워 키, towers.json image) */
  towerImages: Record<string, string>;
  stratagems: Record<string, StratagemDef>;
  stratagemSlots: number;
  gear: GearData;
  loot: LootData;
}
