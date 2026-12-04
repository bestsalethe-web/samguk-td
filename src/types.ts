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
}
