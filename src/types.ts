export interface Pt { x: number; y: number }

export interface TowerDef {
  family: 'archer' | 'barracks';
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
}

export interface GameData {
  towers: Record<string, TowerDef>;
  enemies: Record<string, EnemyDef>;
  rules: Rules;
  stages: StageDef[];
  heroes: Record<string, HeroDef>;
  heroRules: HeroRules;
  sprites: Record<string, SpriteMeta>;
}
