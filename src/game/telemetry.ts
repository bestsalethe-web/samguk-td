// 실측 기록: 킬존 체류 시간, 타워 가동률, 적장·보스 처치 소요 시간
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
}

export interface TowerLog {
  uid: number;
  slot: number;
  family: string;
  name: string;
  tier: number;
  invested: number;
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
  result: 'win' | 'lose' | 'quit' | 'playing' = 'playing';
  livesLeft = 0;
  goldLeft = 0;
  goldSpent = 0;
  damageMult = 1;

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
      utilization: { archer: byFamily('archer'), barracks: byFamily('barracks') },
      waves: this.waves.map((w) => ({ ...w, duration: w.endT != null ? r1(w.endT - w.startT) : null })),
      enemyTypes: typeRows,
      towers: towerRows,
      leadersAndBoss: leaders,
    };
  }
}
