import Phaser from 'phaser';
import type { EnemyDef, MasteryLevel, Pt, TowerDef, TowerFamily } from '../types';
import { PathLine, dist, rand } from './path';
import type { TowerLog, UnitLog } from './telemetry';

let uidSeq = 1;

/** 적을 길막기하는 아군(병사·영웅·의용병) 공통 */
export interface Blocker {
  pos: Pt;
  alive: boolean;
  inContact: boolean;
  target: Enemy | null;
  /** 근접 공격 피해 (vsSoldier=적의 대 병사 배율 적용 대상 여부) */
  takeDamage(amount: number): void;
  readonly isHero?: boolean;
}

/** 피해 출처(타워·영웅·의용병) 기록 */
export interface DamageSource {
  log: { damage: number; kills: number };
  readonly sourceKind: 'tower' | 'hero';
}

// ───────────────────────── 적 ─────────────────────────
export class Enemy {
  readonly uid = uidSeq++;
  readonly key: string;
  readonly def: EnemyDef;
  readonly path: PathLine;
  readonly wave: number;
  readonly maxHp: number;
  hp: number;
  d = 0;
  pos: Pt;
  alive = true;
  done = false; // 처치 또는 이탈
  blockers: Blocker[] = [];
  blockedTime = 0;
  unblockableFor = 0;
  meleeCd = 0;
  rangedCd = 0;
  spawnT: number;
  dwell = 0;
  firstHitT: number | null = null;
  pending = 0; // 비행 중인 화살 피해(과잉 타격 방지)
  // 영웅 스킬 상태이상
  fearT = 0; // 공포: 경로 역주행
  slowT = 0;
  slowPct = 0;
  bleedT = 0;
  bleedDps = 0;
  bleedSrc: DamageSource | null = null;
  /** 군사부 피격: 술법저항 감소(%p, 가장 큰 값 1개만) */
  mrShred = 0;
  // 사기(기획안 3-5)
  fleeing = false;
  routRolled = false;
  moraleSpeed = 1;
  moraleAtk = 1;
  /** 북잡이 이속 오라 배율(매 틱 갱신) */
  auraSpeed = 1;
  /** 장보 오라: 받는 피해 감소(매 틱 갱신) */
  dmgReduce = 0;
  /** 일기토 패배 후 공격 증가 남은 시간 */
  atkBuffT = 0;
  atkBuffPct = 0;
  /** 일기토로 처치(사기 -30 대신 일기토 결과 적용) */
  duelKilled = false;
  log: UnitLog | null = null;
  gfx: Phaser.GameObjects.Container;
  private body: Phaser.GameObjects.Shape;
  private aura: Phaser.GameObjects.Arc | null = null;
  private flag: Phaser.GameObjects.Container;
  private hpBar: Phaser.GameObjects.Rectangle;
  private barW: number;

  constructor(scene: Phaser.Scene, key: string, def: EnemyDef, path: PathLine, wave: number, hpMult: number, now: number) {
    this.key = key;
    this.def = def;
    this.path = path;
    this.wave = wave;
    this.maxHp = Math.round(def.hp * hpMult);
    this.hp = this.maxHp;
    this.spawnT = now;
    this.pos = path.pointAt(0);

    const boss = def.kind === '보스';
    const leader = def.kind === '적장';
    const r = boss ? 22 : leader ? 18 : def.hp >= 150 ? 12 : 9;
    const color = boss ? 0x7a1f1f : leader ? 0xc0392b : ENEMY_COLORS[key] ?? 0xc9b458;
    const parts: Phaser.GameObjects.GameObject[] = [];
    if (leader) {
      // 적장: 금색 고리 + 육각 몸체 + 이름 깃발(일반 적과 한눈에 구분)
      this.aura = scene.add.circle(0, 0, r + 10, 0xf2d27a, 0.18).setStrokeStyle(3, 0xf2d27a, 0.9);
      parts.push(this.aura);
      scene.tweens.add({ targets: this.aura, scale: { from: 0.9, to: 1.25 }, alpha: { from: 1, to: 0.35 }, duration: 800, yoyo: true, repeat: -1 });
    }
    if (def.flying) {
      parts.push(scene.add.ellipse(0, r + 10, r * 1.8, r * 0.7, 0x000000, 0.3));
      this.body = scene.add.polygon(0, 0, [0, -r - 3, r, 0, 0, r + 3, -r, 0], color, 0.85).setStrokeStyle(2, 0xffffff, 0.9);
      scene.tweens.add({ targets: this.body, y: { from: -3, to: 3 }, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
    } else if (leader) {
      const pts: number[] = [];
      for (let k = 0; k < 6; k++) pts.push(Math.cos((Math.PI / 3) * k) * r, Math.sin((Math.PI / 3) * k) * r);
      this.body = scene.add.polygon(0, 0, pts, color).setStrokeStyle(3, 0xf2d27a);
    } else if (def.cavalry) {
      this.body = scene.add.triangle(0, 0, -r, r, r, r, 0, -r, color).setStrokeStyle(2, 0x222222);
    } else if (def.archerReduction) {
      this.body = scene.add.rectangle(0, 0, r * 2, r * 2, color).setStrokeStyle(3, 0x4a3a20); // 목패병: 방패(사각)
    } else {
      this.body = scene.add.circle(0, 0, r, color).setStrokeStyle(2, 0x222222);
    }
    parts.push(this.body);
    this.barW = r * 2 + 6;
    const barBg = scene.add.rectangle(0, -r - 7, this.barW, 4, 0x000000, 0.6);
    this.hpBar = scene.add.rectangle(-this.barW / 2, -r - 7, this.barW, 4, 0x6fdc6f).setOrigin(0, 0.5);
    parts.push(barBg, this.hpBar);
    if (boss || leader) parts.push(scene.add.text(0, 0, def.name[0], { fontFamily: FONT, fontSize: `${r}px`, color: leader ? '#fff4d0' : '#1b1b1b', fontStyle: 'bold' }).setOrigin(0.5));
    else if (def.speedAura) parts.push(scene.add.text(0, 0, '북', { fontFamily: FONT, fontSize: '13px', color: '#2a0f1a', fontStyle: 'bold' }).setOrigin(0.5));
    if (leader) {
      const tag = scene.add
        .text(0, -r - 22, `적장 ${def.name}`, { fontFamily: FONT, fontSize: '13px', color: '#fff4d0', fontStyle: 'bold', backgroundColor: '#8a1f1acc', padding: { x: 5, y: 2 } })
        .setOrigin(0.5);
      parts.push(tag);
    }
    // 도주 표시(흰 깃발)
    this.flag = scene.add.container(0, -r - 16, [
      scene.add.rectangle(0, 4, 2, 16, 0xdddddd),
      scene.add.triangle(8, -1, 0, -5, 0, 5, 12, 0, 0xffffff).setStrokeStyle(1, 0x555555),
    ]);
    this.flag.setVisible(false);
    parts.push(this.flag);
    this.gfx = scene.add.container(this.pos.x, this.pos.y, parts).setDepth(def.flying ? 24 : 20);
  }

  get moveSpeed(): number {
    if (this.fleeing) return this.def.speed * this.fleeMult;
    return this.def.speed * (this.slowT > 0 ? 1 - this.slowPct : 1) * this.moraleSpeed * this.auraSpeed;
  }

  fleeMult = 1;

  /** 근접·원거리 공격 배율(사기 동요 -10%, 일기토 패배 +30%) */
  get atkMult(): number {
    return this.moraleAtk * (this.atkBuffT > 0 ? 1 + this.atkBuffPct : 1);
  }

  get flying(): boolean {
    return !!this.def.flying;
  }

  /** 길막기 가능 여부(병사·영웅·의용병) */
  get blockable(): boolean {
    return !this.flying && !this.fleeing && this.unblockableFor <= 0 && this.fearT <= 0;
  }

  /** 사기 붕괴·혼란: 경로 역주행 도주(목숨 피해 없음) */
  startFlee() {
    if (this.fleeing) return;
    this.fleeing = true;
    this.releaseBlockers();
    this.body.setAlpha(0.55);
    this.flag.setVisible(true);
  }

  /** 술법 피해에 적용할 술법저항 */
  get magicResist(): number {
    return Math.max(0, this.def.magicResist - this.mrShred);
  }

  get blocked(): boolean {
    return this.blockers.some((s) => s.alive && s.inContact);
  }

  takeDamage(amount: number, now: number): number {
    if (!this.alive) return 0;
    if (this.dmgReduce > 0) amount *= 1 - this.dmgReduce;
    const dealt = Math.min(this.hp, amount);
    this.hp -= dealt;
    if (this.firstHitT == null) this.firstHitT = now;
    this.hpBar.width = this.barW * Math.max(0, this.hp / this.maxHp);
    this.hpBar.fillColor = this.hp / this.maxHp > 0.5 ? 0x6fdc6f : this.hp / this.maxHp > 0.25 ? 0xe0c04a : 0xe05a4a;
    if (this.hp <= 0) this.alive = false;
    return dealt;
  }

  heal(amount: number) {
    this.hp = Math.min(this.maxHp, this.hp + amount);
    this.hpBar.width = this.barW * (this.hp / this.maxHp);
  }

  releaseBlockers() {
    for (const s of this.blockers) s.target = null;
    this.blockers = [];
  }

  sync() {
    this.gfx.setPosition(this.pos.x, this.pos.y);
  }

  destroy() {
    this.releaseBlockers();
    this.gfx.destroy();
  }
}

export const ENEMY_COLORS: Record<string, number> = {
  yellow_turban: 0xd9c45a,
  yt_brute: 0xc98b3a,
  taoist: 0x9b7fd1,
  yt_slinger: 0xa8b85a,
  yt_raider: 0xd98a5a,
  yt_drummer: 0xc96a8a,
  yt_shield: 0x8a7a5a,
  talisman_ghost: 0x9fd8f0,
};

// ───────────────────────── 병사 ─────────────────────────
export class Soldier implements Blocker {
  readonly tower: Tower;
  post: Pt;
  pos: Pt;
  hp = 0;
  maxHp = 0;
  armor = 0;
  alive = true;
  respawnT = 0;
  target: Enemy | null = null;
  inContact = false;
  atkCd = 0;
  gfx: Phaser.GameObjects.Container;
  private hpBar: Phaser.GameObjects.Rectangle;

  constructor(scene: Phaser.Scene, tower: Tower, post: Pt) {
    this.tower = tower;
    this.post = post;
    this.pos = { ...tower.pos };
    const body = scene.add.rectangle(0, 0, 12, 12, 0x4a8fd9).setStrokeStyle(2, 0x1b2b44);
    const barBg = scene.add.rectangle(0, -11, 16, 3, 0x000000, 0.6);
    this.hpBar = scene.add.rectangle(-8, -11, 16, 3, 0x7fd0ff).setOrigin(0, 0.5);
    this.gfx = scene.add.container(this.pos.x, this.pos.y, [body, barBg, this.hpBar]).setDepth(19);
    this.applyStats();
    this.hp = this.maxHp;
  }

  applyStats() {
    const def = this.tower.def;
    const ratio = this.maxHp > 0 ? this.hp / this.maxHp : 1;
    this.maxHp = (def.soldierHp ?? 50) * (1 + (this.tower.mast.soldierHpPct ?? 0));
    this.armor = def.soldierArmor ?? 0;
    this.hp = this.maxHp * ratio;
    this.updateBar();
  }

  takeDamage(amount: number) {
    if (!this.alive) return;
    this.hp -= amount * (1 - this.armor);
    this.updateBar();
    if (this.hp <= 0) this.die();
  }

  die() {
    this.alive = false;
    this.inContact = false;
    this.respawnT = this.tower.def.respawn ?? 10;
    if (this.target) {
      this.target.blockers = this.target.blockers.filter((s) => s !== this);
      this.target = null;
    }
    this.gfx.setVisible(false);
  }

  updateBar() {
    this.hpBar.width = 16 * Math.max(0, this.hp / this.maxHp);
  }

  sync() {
    this.gfx.setPosition(this.pos.x, this.pos.y);
  }

  destroy() {
    if (this.target) this.target.blockers = this.target.blockers.filter((s) => s !== this);
    this.gfx.destroy();
  }
}

// ───────────────────────── 타워 ─────────────────────────
export class Tower implements DamageSource {
  readonly uid = uidSeq++;
  readonly sourceKind = 'tower' as const;
  hasteT = 0; // 유비 격문: 공속 증가
  hastePct = 0;
  /** 장각 낙뢰: 기능 정지 남은 시간 */
  stunT = 0;
  readonly slot: number;
  readonly pos: Pt;
  key: string;
  def: TowerDef;
  invested: number;
  builtWaveCounter: number; // 건설 시점까지 시작된 웨이브 수(환급율 판단)
  cd = 0;
  target: Enemy | null = null;
  soldiers: Soldier[] = [];
  rally: Pt | null = null;
  private groundPaths: PathLine[] = [];
  private rallyMarker: Phaser.GameObjects.Container | null = null;
  /** 숙련 스킬 레벨(0 = 미구매) */
  masteryLevel = 0;
  shots = 0; // 관통 주기 계산용
  log: TowerLog;
  gfx: Phaser.GameObjects.Container;
  private scene: Phaser.Scene;
  private label: Phaser.GameObjects.Text;
  private baseRect: Phaser.GameObjects.Rectangle;

  constructor(scene: Phaser.Scene, slot: number, pos: Pt, key: string, def: TowerDef, wavesStarted: number, now: number, paths: PathLine[]) {
    this.scene = scene;
    this.slot = slot;
    this.pos = pos;
    this.key = key;
    this.def = def;
    this.invested = def.cost;
    this.builtWaveCounter = wavesStarted;
    this.baseRect = scene.add.rectangle(0, 0, 44, 44, FAMILY_STYLE[def.family].color).setStrokeStyle(3, 0x1d1f22);
    this.label = scene.add
      .text(0, 0, '', { fontFamily: FONT, fontSize: '12px', color: '#ffffff', fontStyle: 'bold', align: 'center' })
      .setOrigin(0.5);
    this.gfx = scene.add.container(pos.x, pos.y, [this.baseRect, this.label]).setDepth(10);
    this.refreshLabel();
    this.log = {
      uid: this.uid,
      slot,
      family: def.family,
      name: def.name,
      tier: def.tier,
      invested: def.cost,
      builtT: now,
      removedT: null,
      activeTime: 0,
      busyTime: 0,
      damage: 0,
      kills: 0,
    };

    if (def.family === 'barracks') {
      // 집결지: 가장 가까운 지상 경로 위 지점(항상 길 안). 공중 경로는 GameScene에서 제외해 넘김
      this.groundPaths = paths;
      this.rallyMarker = scene.add.container(0, 0, [
        scene.add.rectangle(0, -8, 2, 18, 0xdddddd),
        scene.add.triangle(6, -14, 0, -5, 0, 5, 11, 0, 0x4a8fd9).setStrokeStyle(1, 0x1b2b44),
      ]).setDepth(8).setAlpha(0.85);
      const posts = this.computeRally(pos);
      for (let i = 0; i < (def.soldierCount ?? 3); i++) this.soldiers.push(new Soldier(scene, this, posts[i % posts.length]));
    }
  }

  /** 지정 지점에서 가장 가까운 지상 경로 위로 집결지를 정하고 병사 대기 위치(길 방향으로 나란히) 반환 */
  computeRally(near: Pt): Pt[] {
    let best: { path: PathLine; d: number; pt: Pt; dist: number } | null = null;
    for (const p of this.groundPaths) {
      const n = p.nearest(near);
      if (!best || n.dist < best.dist) best = { path: p, d: n.d, pt: n.pt, dist: n.dist };
    }
    if (!best) {
      this.rally = { ...this.pos };
      return [this.rally];
    }
    this.rally = best.pt;
    this.rallyMarker?.setPosition(best.pt.x, best.pt.y);
    // 길을 따라 앞뒤 18px 간격, 길 중심에서 좌우 최대 8px(길 폭 52px 안)
    const path = best.path;
    const offs = [0, -20, 20, -40];
    const side = [0, 8, -8, 0];
    return offs.map((o, i) => {
      const d = Math.max(0, Math.min(path.length, best!.d + o));
      const a = path.pointAt(Math.max(0, d - 2));
      const b = path.pointAt(Math.min(path.length, d + 2));
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const c = path.pointAt(d);
      return { x: c.x + (-(b.y - a.y) / len) * side[i], y: c.y + ((b.x - a.x) / len) * side[i] };
    });
  }

  /** 집결지 이동: 타워 rallyRange 안의 길 위 지점만 허용. 성공 시 true */
  moveRally(to: Pt): boolean {
    let best: { pt: Pt; dist: number } | null = null;
    for (const p of this.groundPaths) {
      const n = p.nearest(to);
      if (!best || n.dist < best.dist) best = n;
    }
    if (!best || dist(best.pt, this.pos) > (this.def.rallyRange ?? 150)) return false;
    const posts = this.computeRally(best.pt);
    this.soldiers.forEach((s, i) => {
      if (s.target) {
        s.target.blockers = s.target.blockers.filter((x) => x !== s);
        s.target = null;
      }
      s.post = posts[i % posts.length];
    });
    return true;
  }

  refreshLabel() {
    const short = FAMILY_STYLE[this.def.family].short;
    const stars = this.masteryLevel > 0 ? ` ${'★'.repeat(this.masteryLevel)}` : '';
    this.label.setText(`${short}\n${this.def.tier}단${stars}`);
    this.label.setLineSpacing(2);
  }

  upgrade(key: string, def: TowerDef) {
    this.key = key;
    this.def = def;
    this.invested += def.cost;
    this.log.name = def.name;
    this.log.tier = def.tier;
    this.log.invested = this.invested;
    this.refreshLabel();
    for (const s of this.soldiers) s.applyStats();
    this.scene.tweens.add({ targets: this.gfx, scale: { from: 1.25, to: 1 }, duration: 200 });
  }

  /** 다음 숙련 레벨 구매비(없으면 null) */
  get masteryNextCost(): number | null {
    const m = this.def.mastery;
    if (!m || this.masteryLevel >= m.levels.length) return null;
    return m.costs[this.masteryLevel] ?? null;
  }

  buyMastery() {
    const cost = this.masteryNextCost;
    if (cost == null) return;
    this.masteryLevel++;
    this.invested += cost;
    this.log.invested = this.invested;
    this.log.mastery = this.masteryLevel;
    this.refreshLabel();
    for (const s of this.soldiers) s.applyStats();
    this.scene.tweens.add({ targets: this.gfx, scale: { from: 1.2, to: 1 }, duration: 200 });
  }

  /** 현재 숙련 레벨 효과(그 레벨의 총합) */
  get mast(): MasteryLevel {
    const m = this.def.mastery;
    return m && this.masteryLevel > 0 ? m.levels[this.masteryLevel - 1] ?? {} : {};
  }

  rollDamage(): number {
    return rand(this.def.dmgMin, this.def.dmgMax) * (1 + (this.mast.damagePct ?? 0));
  }

  get splashRadius(): number {
    return (this.def.splashRadius ?? 0) + (this.mast.splashAdd ?? 0);
  }

  get slowDur(): number {
    return this.mast.slowDur ?? this.def.slowDur ?? 0;
  }

  /** 격문·숙련(연사) 반영 공격 간격 */
  get interval(): number {
    return this.def.attackSpeed / ((this.hasteT > 0 ? 1 + this.hastePct : 1) * (1 + (this.mast.attackSpeedPct ?? 0)));
  }

  destroy() {
    for (const s of this.soldiers) s.destroy();
    this.rallyMarker?.destroy();
    this.gfx.destroy();
  }
}

// ───────────────────────── 투사체 ─────────────────────────
export class Projectile {
  pos: Pt;
  target: Enemy;
  tower: Tower;
  damage: number;
  speed: number;
  done = false;

  /** 관통 화살(명중 후 뒤쪽 적 1명 추가 타격) */
  pierce = false;
  gfx: Phaser.GameObjects.Shape;

  constructor(scene: Phaser.Scene, tower: Tower, target: Enemy, damage: number, speed: number) {
    this.pos = { x: tower.pos.x, y: tower.pos.y - 10 };
    this.target = target;
    this.tower = tower;
    this.damage = damage;
    this.speed = speed;
    this.gfx =
      tower.def.family === 'mage'
        ? scene.add.circle(this.pos.x, this.pos.y, 6, 0xc79bff).setStrokeStyle(2, 0xffffff, 0.8).setDepth(30)
        : scene.add.rectangle(this.pos.x, this.pos.y, 10, 2, 0xf2e6c8).setDepth(30);
  }

  /** true 반환 시 명중 */
  step(dt: number): boolean {
    const t = this.target.pos;
    const d = dist(this.pos, t);
    const move = this.speed * dt;
    if (d <= move) {
      this.pos = { ...t };
      return true;
    }
    this.pos.x += ((t.x - this.pos.x) / d) * move;
    this.pos.y += ((t.y - this.pos.y) / d) * move;
    this.gfx.setPosition(this.pos.x, this.pos.y).setRotation(Math.atan2(t.y - this.pos.y, t.x - this.pos.x));
    return false;
  }
}

// ───────────────────────── 투석(공성) ─────────────────────────
/** 지점 조준 포물선 투석: 비행 후 착탄 지점 반경 내 전원 피해 */
export class Shell {
  readonly tower: Tower;
  readonly from: Pt;
  readonly to: Pt;
  readonly flight: number;
  readonly damage: number;
  t = 0;
  done = false;
  gfx: Phaser.GameObjects.Arc;
  private shadow: Phaser.GameObjects.Ellipse;

  constructor(scene: Phaser.Scene, tower: Tower, to: Pt, damage: number, flight: number) {
    this.tower = tower;
    this.from = { x: tower.pos.x, y: tower.pos.y - 12 };
    this.to = to;
    this.flight = flight;
    this.damage = damage;
    this.shadow = scene.add.ellipse(to.x, to.y, 16, 7, 0x000000, 0.35).setDepth(6);
    this.gfx = scene.add.circle(this.from.x, this.from.y, 7, 0x6b5a48).setStrokeStyle(2, 0x2a2018).setDepth(31);
  }

  /** true 반환 시 착탄 */
  step(dt: number): boolean {
    this.t += dt;
    const k = Math.min(1, this.t / this.flight);
    const arc = Math.sin(Math.PI * k) * 90;
    this.gfx.setPosition(this.from.x + (this.to.x - this.from.x) * k, this.from.y + (this.to.y - this.from.y) * k - arc);
    this.shadow.setScale(0.6 + 0.6 * k);
    return k >= 1;
  }

  destroy() {
    this.gfx.destroy();
    this.shadow.destroy();
  }
}

/** 계열별 임시 도형 색·약칭(타워 아트 전까지) */
export const FAMILY_STYLE: Record<TowerFamily, { color: number; short: string; name: string }> = {
  archer: { color: 0x5a8f4a, short: '궁', name: '궁병' },
  barracks: { color: 0x3f6aa8, short: '병', name: '병영' },
  mage: { color: 0x7a4fa8, short: '책', name: '책사' },
  siege: { color: 0x8a5a2a, short: '공', name: '공성' },
};

export const FONT = '"Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo","Nanum Gothic",sans-serif';
