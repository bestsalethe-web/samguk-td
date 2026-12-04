// 실측 기록: 킬존 체류 시간, 타워·영웅 가동률, 영웅 DPS 비중, 적장·보스 처치 소요 시간
import type { HeroLog } from './hero';
export interface WaveLog {
  wave: number;
  startT: number;
  endT: number | null;
  spawned: number;
  killed: number;
  leaked: number;
  livesLost: number;
  killGold: number;
  earlyCallBonus: number;
  goldAtStart: number;
  towerDamage: number;
  heroDamage: number;
  /** 도주 중 처치된 수 */
  routKilled?: number;
}

export interface MoraleLog {
  wave: number;
  min: number;
  end: number;
  collapsed: boolean;
  routed: number;
  escaped: number;
  routGold: number;
}

export interface DuelLog {
  wave: number;
  leader: string;
  hero: string;
  auto: boolean;
  outcome: string;
  score: number | null;
  diff: number;
  perfectMs: number;
}

export interface TowerLog {
  uid: number;
  slot: number;
  family: string;
  name: string;
  tier: number;
  invested: number;
  mastery?: number;
  builtT: number;
  removedT: number | null;
  activeTime: number; // 전투 중(적 존재) 시간
  busyTime: number; // 공격 대상이 있었던 시간
  damage: number;
  kills: number;
}

export interface TypeAgg {
  name: string;
  spawned: number;
  killed: number;
  leaked: number;
  dwellSum: number; // 킬존(타워 사거리·병사 교전) 체류 합
  lifeSum: number; // 등장~퇴장 시간 합
}

export interface UnitLog {
  key: string;
  name: string;
  kind: string;
  hp: number;
  wave: number;
  spawnT: number;
  firstHitT: number | null;
  endT: number | null;
  result: 'killed' | 'leaked' | 'alive';
  dwell: number;
}

export class Telemetry {
  stageId: string;
  startedAtISO = new Date().toISOString();
  combatTime = 0;
  totalTime = 0;
  waves: WaveLog[] = [];
  towers: TowerLog[] = [];
  types: Record<string, TypeAgg> = {};
  units: UnitLog[] = [];
  heroes: HeroLog[] = [];
  /** 주장 제도 편성(주장·단독 여부·출전·남은 형제) */
  lead: { lead: string; solo: boolean; heroes: string[]; rest: string[] } | null = null;
  morale: MoraleLog[] = [];
  duels: DuelLog[] = [];
  result: 'win' | 'lose' | 'quit' | 'playing' = 'playing';
  livesLeft = 0;
  goldLeft = 0;
  goldSpent = 0;
  damageMult = 1;
  /** 맵 오브젝트(모병소) 사용 기록 */
  objects: { name: string; uses: number; damage: number; kills: number }[] = [];
  /** 킬존 체류(설계 기준, 12-04 재정의): 종료 시점 타워 배치에서 잡병(70px/s)이 사거리 안을 지나는 시간. 경로별 */
  killZonePass: number[] = [];
  /** MVP 5번: 출진 편성·계책·보스 스킬·적 정보 카드·척후 사용 기록 */
  extra: Record<string, unknown> = {};

  constructor(stageId: string) {
    this.stageId = stageId;
  }

  type(key: string, name: string): TypeAgg {
    return (this.types[key] ??= { name, spawned: 0, killed: 0, leaked: 0, dwellSum: 0, lifeSum: 0 });
  }

  summary() {
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const pct = (n: number) => Math.round(n * 1000) / 10;
    const typeRows = Object.entries(this.types).map(([key, t]) => ({
      key,
      name: t.name,
      spawned: t.spawned,
      killed: t.killed,
      leaked: t.leaked,
      avgDwell: t.spawned ? r1(t.dwellSum / t.spawned) : 0,
      avgLife: t.spawned ? r1(t.lifeSum / t.spawned) : 0,
    }));
    const towerRows = this.towers.map((t) => ({
      slot: t.slot + 1,
      name: t.name,
      tier: t.tier,
      mastery: t.mastery ?? 0,
      invested: t.invested,
      utilization: t.activeTime > 0 ? pct(t.busyTime / t.activeTime) : 0,
      damage: Math.round(t.damage),
      kills: t.kills,
      dpsWhileBusy: t.busyTime > 0 ? r1(t.damage / t.busyTime) : 0,
    }));
    const byFamily = (fam: string) => {
      const ts = this.towers.filter((t) => t.family === fam);
      const a = ts.reduce((s, t) => s + t.activeTime, 0);
      const b = ts.reduce((s, t) => s + t.busyTime, 0);
      return a > 0 ? pct(b / a) : null;
    };
    const normal = Object.entries(this.types).filter(([, t]) => t.spawned > 0);
    const allDwell = normal.reduce((s, [, t]) => s + t.dwellSum, 0);
    const allCount = normal.reduce((s, [, t]) => s + t.spawned, 0);
    const leaders = this.units.map((u) => ({
      name: u.name,
      kind: u.kind,
      wave: u.wave,
      hp: u.hp,
      result: u.result,
      timeToKill: u.endT != null && u.firstHitT != null && u.result === 'killed' ? r1(u.endT - u.firstHitT) : null,
      dpsOnUnit: u.endT != null && u.firstHitT != null && u.result === 'killed' ? r1(u.hp / Math.max(0.1, u.endT - u.firstHitT)) : null,
      dwell: r1(u.dwell),
    }));
    // 영웅 DPS 비중: 기획안 4장 정의(W3 이후 평균) + 전체
    const share = (ws: WaveLog[]) => {
      const h = ws.reduce((a, w) => a + w.heroDamage, 0);
      const t = ws.reduce((a, w) => a + w.towerDamage, 0);
      return h + t > 0 ? pct(h / (h + t)) : null;
    };
    const heroRows = this.heroes.map((h) => ({
      id: h.id,
      name: h.name,
      level: h.level,
      reinforcement: h.reinforcement,
      deployedSeconds: r1(h.deployedTime),
      utilization: h.deployedTime > 0 ? pct(h.busyTime / h.deployedTime) : null,
      deadSeconds: r1(h.deadTime),
      deaths: h.deaths,
      damage: Math.round(h.damage),
      skillDamage: Math.round(h.skillDamage),
      kills: h.kills,
      dpsWhileBusy: h.busyTime > 0 ? r1((h.damage - h.skillDamage) / h.busyTime) : 0,
      damageTaken: Math.round(h.damageTaken),
      healing: Math.round(h.healing),
      casts: h.casts,
      summons: h.summons,
    }));
    const dep = this.heroes.filter((h) => !h.reinforcement);
    const depT = dep.reduce((a, h) => a + h.deployedTime, 0);
    return {
      stageId: this.stageId,
      result: this.result,
      startedAt: this.startedAtISO,
      playSeconds: r1(this.totalTime),
      combatSeconds: r1(this.combatTime),
      livesLeft: this.livesLeft,
      goldLeft: this.goldLeft,
      goldSpent: this.goldSpent,
      heroStandInDamageMult: this.damageMult,
      killZoneDwellAvg: allCount ? r1(allDwell / allCount) : 0,
      killZonePass: this.killZonePass,
      utilization: { archer: byFamily('archer'), barracks: byFamily('barracks'), mage: byFamily('mage'), siege: byFamily('siege'), hero: depT > 0 ? pct(dep.reduce((a, h) => a + h.busyTime, 0) / depT) : null },
      heroShare: { w3plus: share(this.waves.filter((w) => w.wave >= 3)), all: share(this.waves) },
      heroes: heroRows,
      lead: this.lead,
      mapObjects: this.objects,
      waves: this.waves.map((w) => {
        const m = this.morale.find((x) => x.wave === w.wave);
        return { ...w, duration: w.endT != null ? r1(w.endT - w.startT) : null, moraleMin: m?.min ?? null, moraleEnd: m?.end ?? null, collapsed: m?.collapsed ?? false, routed: m?.routed ?? 0, escaped: m?.escaped ?? 0, routGold: m?.routGold ?? 0 };
      }),
      morale: {
        collapsedWaves: this.morale.filter((m) => m.collapsed).map((m) => m.wave),
        routed: this.morale.reduce((a, m) => a + m.routed, 0),
        routGold: this.morale.reduce((a, m) => a + m.routGold, 0),
      },
      duels: this.duels,
      enemyTypes: typeRows,
      towers: towerRows,
      leadersAndBoss: leaders,
      ...this.extra,
    };
  }
}
